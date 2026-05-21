import type { Bridge } from "typecraft";
import { TextDisplay } from "typecraft/classes/TextDisplay";
import { Player } from "typecraft/classes/Player";
import { Events, type UUID } from "typecraft/types";
import { horizontalDist } from "../lib/math";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Items } from "../registries";
import { addXp } from "../skills/SkillSet";
import { playLevelUpFx } from "../ui/LevelUpFx";
import type { NodeInstance } from "./NodeInstance";
import type { NodeSpawner } from "./NodeSpawner";

const PROGRESS_UPDATE_MS = 200;
const PROGRESS_BAR_CELLS = 20;
const MINING_RANGE = 5; // blocks; cancel if player walks farther

interface ActiveMining {
  playerUuid: UUID;
  node: NodeInstance;
  startedAt: number;
  /** TextDisplay used as the in-world progress bar above the node. */
  progressDisplayUuid: UUID;
  /** Interval timer driving the progress-bar updates + tick particles/sound. */
  updateInterval: NodeJS.Timeout;
  /** Final completion timer. */
  completeTimer: NodeJS.Timeout;
}

/**
 * Wynncraft-style mining flow.
 *
 *   1. Player right-clicks an ItemDisplay node → start mining session.
 *   2. Spawn a TextDisplay above the node showing the progress bar.
 *   3. Every 200ms: update the text + emit a few cobblestone particles +
 *      play a stone-hit sound. Also: validate the player is still within
 *      `MINING_RANGE` blocks; cancel if not.
 *   4. After `miningTimeMs`: roll drops, award XP, despawn the node visuals,
 *      schedule respawn via NodeSpawner.setDepleted.
 *   5. On any interrupt (player disconnects, walks away, starts new mine):
 *      clear interval + timer, remove progress display, free the node.
 */
export class MiningManager {
  private readonly activeByPlayer = new Map<UUID, ActiveMining>();

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager,
    private readonly spawner: NodeSpawner,
  ) {}

  install(): void {
    this.bridge.on(
      Events.Player.InteractEntity,
      ({ player, entityUuid }) => {
        const node = this.spawner.resolveByEntityUuid(entityUuid);
        if (!node) return; // not a node — let other handlers proceed
        if (node.state !== "active") {
          // depleted or already being mined
          void this.bridge.player
            .sendActionBar({
              uuid: player.uuid,
              text:
                node.state === "mining"
                  ? "<red>Someone's already on this</red>"
                  : "<gray>Already mined — respawning soon</gray>",
            })
            .catch(() => undefined);
          return { cancel: true };
        }
        if (this.activeByPlayer.has(player.uuid)) {
          // Player already mining — ignore (avoids accidental double-clicks
          // starting parallel sessions).
          return { cancel: true };
        }
        void this.start(player.uuid, node).catch((e) =>
          log.warn("Mining", `start failed for ${node.instanceId}`, e),
        );
        return { cancel: true };
      },
      { cancellable: true, deadlineMs: 30 },
    );

    // Cancel mining when the player disconnects.
    this.bridge.on(Events.Player.Quit, ({ player }) => {
      const active = this.activeByPlayer.get(player.uuid);
      if (active) this.abort(active, "disconnect");
    });
  }

  private async start(playerUuid: UUID, node: NodeInstance): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    node.state = "mining";
    node.miningPlayerUuid = playerUuid;

    // Spawn the progress TextDisplay above the node.
    const progressDisplay = await TextDisplay.create(this.bridge, {
      location: {
        ...node.location,
        y: node.location.y + 1.3,
      },
      text: this.renderProgress(node, 0),
      billboard: "CENTER",
      viewRange: 32,
      shadowed: true,
      seeThrough: false,
      scale: 0.65,
      backgroundColor: 0x60_00_00_00,
    });

    const startedAt = Date.now();
    const updateInterval = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const frac = Math.min(1, elapsed / node.def.miningTimeMs);
      // Update progress text.
      void this.bridge.display
        .update({
          uuid: progressDisplay.uuid,
          text: this.renderProgress(node, frac),
        })
        .catch(() => undefined);
      // Range check + particle/sound tick.
      void this.tickFx(playerUuid, node, frac).catch(() => undefined);
    }, PROGRESS_UPDATE_MS);

    const completeTimer = setTimeout(() => {
      const active = this.activeByPlayer.get(playerUuid);
      if (!active) return;
      void this.complete(active).catch((e) =>
        log.warn("Mining", `complete failed for ${node.instanceId}`, e),
      );
    }, node.def.miningTimeMs);

    this.activeByPlayer.set(playerUuid, {
      playerUuid,
      node,
      startedAt,
      progressDisplayUuid: progressDisplay.uuid,
      updateInterval,
      completeTimer,
    });

    await this.bridge.player
      .playSound({
        uuid: playerUuid,
        sound: "BLOCK_STONE_HIT",
        volume: 0.6,
        pitch: 0.8,
      })
      .catch(() => undefined);
  }

  private async tickFx(
    playerUuid: UUID,
    node: NodeInstance,
    frac: number,
  ): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;
    // Range-cancel: fetch fresh location every tick.
    //
    // We CAN'T use session.lastLocation here — that only updates on chunk
    // crossings (Player.Move event is filtered to chunk-cross only) so a
    // player standing on top of a node can have a `lastLocation` 16+ blocks
    // away from the actual node. That made every mining attempt false-cancel.
    // The Player.get RPC is cheap (one per 200ms during an active session,
    // bounded by mining time).
    const fresh = await Player.get(this.bridge, { uuid: playerUuid }).catch(
      () => null,
    );
    const liveLoc = fresh?.location ?? session.lastLocation;
    if (liveLoc) {
      const dist = horizontalDist(liveLoc, node.location);
      if (liveLoc.world !== node.location.world || dist > MINING_RANGE) {
        const active = this.activeByPlayer.get(playerUuid);
        if (active) this.abort(active, "out_of_range");
        return;
      }
      // Update session cache opportunistically so other subsystems benefit.
      session.lastLocation = liveLoc;
    }
    // Particle puff + thump sound on alternating ticks.
    await Promise.allSettled([
      this.bridge.world.spawnParticle({
        location: { ...node.location, y: node.location.y + 0.2 },
        particle: "POOF", // safe, data-less Paper particle
        count: 6,
        offsetX: 0.3,
        offsetY: 0.2,
        offsetZ: 0.3,
        speed: 0.02,
      }),
      this.bridge.player.playSound({
        uuid: playerUuid,
        sound: "BLOCK_STONE_HIT",
        volume: 0.4,
        pitch: 0.8 + Math.random() * 0.4,
      }),
    ]);
    void frac; // currently unused; reserved for crescendo audio mixing
  }

  private async complete(active: ActiveMining): Promise<void> {
    const { playerUuid, node } = active;
    this.cleanupActive(active);

    const session = this.sessions.get(playerUuid);
    if (!session) {
      // Player gone — still take the node out of rotation so it can respawn.
      await this.spawner.setDepleted(node, node.def.respawnSeconds);
      return;
    }

    // Roll drops.
    const totalDrops: Array<{ itemId: string; amount: number }> = [];
    for (const d of node.def.drops) {
      if (Math.random() <= d.chance) {
        totalDrops.push({ itemId: d.itemId, amount: d.amount });
      }
    }

    // Deliver drops.
    for (const drop of totalDrops) {
      const item = Items.get(drop.itemId);
      if (!item) continue;
      await this.bridge.player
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

    // Award XP and trigger level-up FX if applicable.
    const evt = addXp(session.state, node.def.skill, node.def.xp);
    session.markDirty();
    if (evt) {
      void playLevelUpFx(
        this.bridge,
        playerUuid,
        session.lastLocation,
        evt.skillId,
        evt.fromLevel,
        evt.toLevel,
      );
    }

    // Completion FX: big particle burst + clink sound + action-bar receipt.
    await Promise.allSettled([
      this.bridge.world.spawnParticle({
        location: { ...node.location, y: node.location.y + 0.4 },
        particle: "EXPLOSION",
        count: 1,
        offsetX: 0,
        offsetY: 0,
        offsetZ: 0,
        speed: 0,
      }),
      this.bridge.world.spawnParticle({
        location: { ...node.location, y: node.location.y + 0.4 },
        particle: "FIREWORK",
        count: 12,
        offsetX: 0.3,
        offsetY: 0.5,
        offsetZ: 0.3,
        speed: 0.05,
      }),
      this.bridge.player.playSound({
        uuid: playerUuid,
        sound: "BLOCK_AMETHYST_BLOCK_CHIME",
        volume: 1.0,
        pitch: 1.0 + Math.min(0.5, node.def.tier * 0.1),
      }),
    ]);

    const dropSummary = totalDrops
      .map((d) => `+${d.amount} ${this.itemName(d.itemId)}`)
      .join(" <gray>·</gray> ");
    await this.bridge.player.sendActionBar({
      uuid: playerUuid,
      text: `<green>Mined ${node.def.displayName}</green><gray> · </gray>${dropSummary} <gray>·</gray> <aqua>+${node.def.xp}xp ${node.def.skill}`,
    });

    // Take the node out of rotation; spawner will respawn it after the cooldown.
    await this.spawner.setDepleted(node, node.def.respawnSeconds);

    if (process.env.LOG_TICK === "1") {
      log.debug(
        "Mining",
        `${session.name} mined ${node.instanceId}: ${totalDrops.length} drops, +${node.def.xp} ${node.def.skill} xp`,
      );
    }
  }

  private abort(
    active: ActiveMining,
    reason: "out_of_range" | "disconnect" | "manual",
  ): void {
    const { playerUuid, node } = active;
    this.cleanupActive(active);
    // Node returns to active state; no respawn timer.
    node.state = "active";
    node.miningPlayerUuid = undefined;
    if (reason === "out_of_range") {
      void this.bridge.player
        .sendActionBar({
          uuid: playerUuid,
          text: "<gray>Mining cancelled — too far from the node.</gray>",
        })
        .catch(() => undefined);
    }
    if (process.env.LOG_TICK === "1") {
      log.debug(
        "Mining",
        `${playerUuid} aborted ${node.instanceId} (${reason})`,
      );
    }
  }

  private cleanupActive(active: ActiveMining): void {
    clearInterval(active.updateInterval);
    clearTimeout(active.completeTimer);
    void this.bridge.entity
      .remove({ uuid: active.progressDisplayUuid })
      .catch(() => undefined);
    this.activeByPlayer.delete(active.playerUuid);
  }

  private renderProgress(node: NodeInstance, frac: number): string {
    const filled = Math.round(frac * PROGRESS_BAR_CELLS);
    const empty = PROGRESS_BAR_CELLS - filled;
    const pct = Math.round(frac * 100);
    return `${node.def.displayName}\n<green>${"█".repeat(filled)}<dark_gray>${"█".repeat(empty)} <yellow>${pct}%`;
  }

  private itemName(id: string): string {
    return Items.get(id)?.display ?? id;
  }
}
