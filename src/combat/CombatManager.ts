import type { Bridge } from "typecraft";
import { TextDisplay } from "typecraft/classes/TextDisplay";
import { Events, type UUID } from "typecraft/types";
import { rollDamage } from "./damage";
import { rollDrops } from "./DropTable";
import { log } from "../lib/log";
import type { MobTracker } from "../entities/MobTracker";
import { updateNameplate } from "../entities/Nameplate";
import { computeStats } from "../players/PlayerStats";
import type { SessionManager } from "../players/SessionManager";
import type { StatsManager } from "../players/StatsManager";
import { Items } from "../registries";
import { addXp } from "../skills/SkillSet";
import { playLevelUpFx } from "../ui/LevelUpFx";

/**
 * Owns combat math + Entity.Damage subscription + post-kill rewards.
 *
 * Damage flow:
 *   1. Player swings at a mob → Bukkit fires EntityDamageByEntity at HIGHEST.
 *   2. Our cancellable handler runs: we cancel Bukkit's calculation, compute
 *      our own using rollDamage, mutate the MobInstance.hp authoritatively.
 *   3. We sync visual via `entity.setHealth` (won't re-trigger EntityDamage).
 *   4. Spawn a floating damage number for feel.
 *   5. If hp <= 0, call `entity.kill` to trigger the visual death — that
 *      fires Entity.Death which MobTracker routes to our death handler
 *      below (drops + XP).
 *
 * The recursion guard: setHealth doesn't fire EntityDamage. kill does fire
 * Entity.Death but not Entity.Damage. So no loops.
 */
export class CombatManager {
  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager,
    private readonly tracker: MobTracker,
    private readonly stats: StatsManager
  ) {}

  install(): void {
    // Player-on-mob damage: we override the formula entirely.
    // IMPORTANT: cancellable handlers MUST return synchronously — the Bukkit
    // main thread is blocked in EventBus.emitAsk awaiting our reply, so any
    // bridge cmd we await inside the handler can't be processed (the main
    // thread is the very thing processing those cmds). Compute the decision,
    // mutate our state, fire side-effects with `void`, return the cancel.
    this.bridge.on(
      Events.Entity.Damage,
      (payload) => this.onDamage(payload),
      { cancellable: true, deadlineMs: 40 }
    );
    // Drop loot + award XP on mob death.
    this.tracker.onDeath((mob, killerUuid) => this.onMobDeath(mob, killerUuid));
  }

  private onDamage(payload: {
    entity: { uuid: UUID; type: string };
    attacker?: { uuid: UUID; type: string };
    attackerShooter?: { uuid: UUID; type: string };
    damage: number;
  }): { cancel: boolean } | void {
    const mob = this.tracker.get(payload.entity.uuid);
    if (!mob) return; // not one of our tracked mobs — leave vanilla alone

    // Identify the player attacker. For projectiles, the shooter is the player.
    const attackerUuid =
      payload.attackerShooter?.uuid ?? payload.attacker?.uuid ?? null;
    const attackerSession = attackerUuid ? this.sessions.get(attackerUuid) : null;

    if (!attackerSession) {
      // Non-player damage (env, mob-on-mob). Let vanilla resolve it; just keep
      // our authoritative HP in sync.
      mob.hp = Math.max(0, mob.hp - payload.damage);
      return; // don't cancel
    }

    // Resolve player stats. Prefer the cached value, fall back to a fresh
    // compute if for any reason we don't have one cached.
    const playerStats =
      this.stats.get(attackerSession.uuid) ?? computeStats(attackerSession.state);
    const result = rollDamage({
      stats: playerStats,
      weaponBonus: 0, // TODO Phase 8: read from weapon Item def
      mobDefense: mob.def.baseDefense,
    });

    mob.hp = Math.max(0, mob.hp - result.damage);
    mob.lastAttacker = attackerSession.uuid;

    // ALL side effects fire-and-forget. setHealth/kill is processed by the
    // Bukkit main thread AFTER our cancel reply unblocks it.
    if (mob.hp > 0) {
      void this.bridge.entity
        .setHealth({ uuid: mob.uuid, amount: mob.hp })
        .catch(() => undefined);
      if (mob.nameplateUuid) {
        void updateNameplate(this.bridge, mob.nameplateUuid, mob.def, mob.hp);
      }
    } else {
      // Trigger visual death. Entity.Death will fire post-cancel and route to
      // tracker.onDeath → onMobDeath (which is itself async-safe).
      void this.bridge.entity.kill({ uuid: mob.uuid }).catch(() => undefined);
    }

    // Floating damage number — always fire-and-forget.
    void TextDisplay.floatingDamage(
      this.bridge,
      mob.lastLocation,
      result.damage,
      result.crit,
      20
    ).catch(() => undefined);

    return { cancel: true };
  }

  private async onMobDeath(
    mob: import("../entities/MobInstance").MobInstance,
    killerUuid: UUID | null
  ): Promise<void> {
    if (!killerUuid) return;
    const session = this.sessions.get(killerUuid);
    if (!session) return;

    // Credits.
    const drops = rollDrops(mob.def);
    if (drops.credits > 0) {
      session.state.credits += drops.credits;
      session.state.killCount += 1;
      session.markDirty();
    }

    // XP. Use the appropriate skill xpAward; default to melee for now.
    const xpAmount = mob.def.xpAward.melee ?? 0;
    if (xpAmount > 0) {
      const evt = addXp(session.state, "melee", xpAmount);
      session.markDirty();
      if (evt) {
        // Push the new derived stats to Bukkit (max HP grows, etc.) before
        // the FX so the title's "you're stronger now" feels true immediately.
        await this.stats.refresh(session.uuid).catch(() => undefined);
        await playLevelUpFx(
          this.bridge,
          session.uuid,
          session.lastLocation,
          evt.skillId,
          evt.fromLevel,
          evt.toLevel
        );
      }
    }

    // Item drops: deliver to player inventory directly. (No on-ground entity
    // hop for now — simpler, less spammy for low-tier mobs.)
    for (const drop of drops.items) {
      const itemDef = Items.get(drop.itemId);
      if (!itemDef) continue;
      await this.bridge.player
        .give({
          uuid: session.uuid,
          item: {
            material: itemDef.material as never,
            amount: drop.amount,
            name: itemDef.display,
            lore: itemDef.lore,
          },
        })
        .catch((e) => log.warn("Combat", `give failed for ${drop.itemId}`, e));
    }

    if (process.env.LOG_TICK === "1") {
      log.debug(
        "Combat",
        `${session.name} killed ${mob.defId}: +${drops.credits}c +${xpAmount}xp items=${drops.items.length}`
      );
    }
  }
}
