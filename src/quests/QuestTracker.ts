import type { Bridge } from "typecraft";
import { Events, type UUID } from "typecraft/types";
import { QuestRepo } from "../db/repos/QuestRepo";
import { log } from "../lib/log";
import type { MobTracker } from "../entities/MobTracker";
import type { NpcSpawner } from "../npcs/NpcSpawner";
import type { SessionManager } from "../players/SessionManager";
import { Items, Npcs, Quests, Skills } from "../registries";
import type { QuestDef, QuestStep } from "../registries/schemas";
import { addXp } from "../skills/SkillSet";
import { playLevelUpFx } from "../ui/LevelUpFx";
import { questStateId, type QuestStateDoc } from "./QuestState";

/**
 * Drives quest step progression and rewards.
 *
 * Step kinds (see schemas.ts):
 *   - mobKill   — Entity.Death where the killer is our player, and the mob
 *                 matches step.mobId
 *   - talkTo    — Player.InteractEntity where the target NPC matches step.npcId
 *   - collectItem — out of scope for this drop; QuestTracker doesn't poll
 *                 inventory yet (Phase 7b)
 *
 * Persistence: every progress update writes to Mongo immediately (small docs,
 * no need to batch). The in-memory `PlayerSession.activeQuests` mirror is the
 * hot-path source; Mongo is fallback for fresh logins.
 */
export class QuestTracker {
  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager,
    private readonly tracker: MobTracker,
    private readonly spawner: NpcSpawner
  ) {}

  install(): void {
    // Mob-kill progression. Routed via MobTracker's death registration so we
    // get the killer UUID even when the death-event killer field is null
    // (e.g. DoT or projectile kills).
    this.tracker.onDeath((mob, killerUuid) => {
      if (!killerUuid) return;
      const session = this.sessions.get(killerUuid);
      if (!session) return;
      void this.advanceMobKill(killerUuid, mob.defId).catch((e) =>
        log.warn("Quest", `mobKill advance failed`, e)
      );
    });

    // talkTo progression. Hooked on InteractEntity, not a separate event —
    // when a player right-clicks an NPC, DialogueEngine already cancels the
    // vanilla trade and opens the dialog. We piggyback here, since dialog
    // and quest-completion go hand-in-hand.
    this.bridge.on(Events.Player.InteractEntity, ({ player, entityUuid }) => {
      const npcId = this.spawner.npcIdForEntity(entityUuid);
      if (!npcId) return;
      void this.advanceTalkTo(player.uuid, npcId).catch((e) =>
        log.warn("Quest", `talkTo advance failed`, e)
      );
    });
  }

  /**
   * Start a quest for the player. Returns true on success, false if already
   * active / complete or if level requirement isn't met.
   */
  async start(playerUuid: UUID, questId: string): Promise<boolean> {
    const session = this.sessions.get(playerUuid);
    if (!session) return false;
    const quest = Quests.get(questId);
    if (!quest) {
      log.warn("Quest", `unknown quest '${questId}'`);
      return false;
    }
    if (session.activeQuests.has(questId)) {
      await this.bridge.player
        .sendActionBar({
          uuid: playerUuid,
          text: `<gray>Already active: ${quest.title}`,
        })
        .catch(() => undefined);
      return false;
    }
    // Check existing Mongo state — we may have completed it before.
    const prior = await QuestRepo.get(playerUuid, questId);
    if (prior?.status === "complete") {
      await this.bridge.player
        .sendActionBar({
          uuid: playerUuid,
          text: `<gray>Already completed: ${quest.title}`,
        })
        .catch(() => undefined);
      return false;
    }

    const doc: QuestStateDoc = {
      _id: questStateId(playerUuid, questId),
      playerUuid,
      questId,
      status: "active",
      stepProgress: Object.fromEntries(quest.steps.map((s) => [s.id, 0])),
      startedAt: Date.now(),
    };
    await QuestRepo.upsert(doc);
    session.activeQuests.set(questId, doc);

    await this.bridge.player
      .sendTitle({
        uuid: playerUuid,
        title: "<gold><bold>Quest accepted",
        subtitle: quest.title,
        fadeInTicks: 5,
        stayTicks: 50,
        fadeOutTicks: 10,
      })
      .catch(() => undefined);
    log.info("Quest", `${playerUuid} started '${questId}'`);
    return true;
  }

  /** Increment mobKill progress for any active quest with a matching step. */
  private async advanceMobKill(playerUuid: UUID, mobDefId: string): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    for (const state of session.activeQuests.values()) {
      const quest = Quests.get(state.questId);
      if (!quest) continue;
      const step = this.currentStep(quest, state);
      if (!step || step.kind !== "mobKill" || step.mobId !== mobDefId) continue;

      const before = state.stepProgress[step.id] ?? 0;
      const after = Math.min(step.count, before + 1);
      state.stepProgress[step.id] = after;

      const stepComplete = after >= step.count;
      await QuestRepo.upsert(state);

      if (stepComplete) {
        // Try to advance the rest of the quest (in case the next step is
        // immediately completable, e.g. if it's a talkTo and the player is
        // standing next to that NPC).
        await this.afterStep(playerUuid, quest, state, step);
      } else {
        await this.bridge.player
          .sendActionBar({
            uuid: playerUuid,
            text: `<gold>${quest.title}</gold> <gray>· ${after}/${step.count}`,
          })
          .catch(() => undefined);
      }
    }
  }

  /** Mark talkTo step complete when player interacts with the right NPC. */
  private async advanceTalkTo(playerUuid: UUID, npcId: string): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    for (const state of session.activeQuests.values()) {
      const quest = Quests.get(state.questId);
      if (!quest) continue;
      const step = this.currentStep(quest, state);
      if (!step || step.kind !== "talkTo" || step.npcId !== npcId) continue;
      // Mark the step done (use count=1 as the boolean equivalent).
      state.stepProgress[step.id] = 1;
      await QuestRepo.upsert(state);
      await this.afterStep(playerUuid, quest, state, step);
    }
  }

  /**
   * Step completion: announce, then either advance to the next step or
   * complete the quest entirely.
   */
  private async afterStep(
    playerUuid: UUID,
    quest: QuestDef,
    state: QuestStateDoc,
    completedStep: QuestStep
  ): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    const next = this.currentStep(quest, state);
    if (!next) {
      // No more steps → complete quest.
      await this.completeQuest(playerUuid, quest, state);
      return;
    }

    await this.bridge.player
      .sendTitle({
        uuid: playerUuid,
        title: "<green>Step complete",
        subtitle: next.description ?? this.defaultDescription(next),
        fadeInTicks: 5,
        stayTicks: 40,
        fadeOutTicks: 10,
      })
      .catch(() => undefined);
    void completedStep; // for future audit logging
  }

  private async completeQuest(
    playerUuid: UUID,
    quest: QuestDef,
    state: QuestStateDoc
  ): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    state.status = "complete";
    state.completedAt = Date.now();
    await QuestRepo.upsert(state);
    session.activeQuests.delete(quest.id);

    // Pay rewards.
    if (quest.rewards.credits > 0) {
      session.state.credits += quest.rewards.credits;
      session.markDirty();
    }
    for (const xp of quest.rewards.xp) {
      if (!Skills.has(xp.skill)) continue;
      const evt = addXp(session.state, xp.skill, xp.amount);
      session.markDirty();
      if (evt) {
        void playLevelUpFx(
          this.bridge,
          playerUuid,
          session.lastLocation,
          evt.skillId,
          evt.fromLevel,
          evt.toLevel
        );
      }
    }
    for (const drop of quest.rewards.items) {
      const item = Items.get(drop.itemId);
      if (!item) continue;
      void this.bridge.player
        .give({
          uuid: playerUuid,
          item: {
            material: item.material as never,
            amount: drop.amount,
            name: item.display,
            lore: item.lore,
          },
        })
        .catch(() => undefined);
    }

    await this.bridge.player
      .sendTitle({
        uuid: playerUuid,
        title: "<gold><bold>QUEST COMPLETE",
        subtitle: `${quest.title} <gray>· <yellow>+${quest.rewards.credits} credits`,
        fadeInTicks: 5,
        stayTicks: 80,
        fadeOutTicks: 15,
      })
      .catch(() => undefined);
    void this.bridge.events.chat.broadcast({
      text: `<gray>[</gray><gold>Quest</gold><gray>]</gray> <yellow>${session.name}</yellow> <gray>completed <white>${quest.title}`,
      format: "mini",
    });
    void this.bridge.player
      .playSound({
        uuid: playerUuid,
        sound: "UI_TOAST_CHALLENGE_COMPLETE",
        volume: 0.8,
        pitch: 1,
      })
      .catch(() => undefined);
    log.info("Quest", `${session.name} completed '${quest.id}'`);
  }

  /** Returns the first step that isn't yet completed, or null when all done. */
  private currentStep(quest: QuestDef, state: QuestStateDoc): QuestStep | null {
    for (const step of quest.steps) {
      const target = step.kind === "talkTo" ? 1 : step.count;
      const progress = state.stepProgress[step.id] ?? 0;
      if (progress < target) return step;
    }
    return null;
  }

  private defaultDescription(step: QuestStep): string {
    if (step.description) return step.description;
    switch (step.kind) {
      case "mobKill":
        return `<gray>Kill ${step.count}× ${step.mobId}`;
      case "talkTo": {
        const npc = Npcs.get(step.npcId);
        return `<gray>Talk to ${npc?.displayName ?? step.npcId}`;
      }
      case "collectItem":
        return `<gray>Collect ${step.count}× ${step.itemId}`;
    }
  }
}
