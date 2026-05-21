import type { Bridge } from "typecraft";
import { Events } from "typecraft/types";
import { CONST } from "../config";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";

/**
 * Handles player death. The actual respawn-teleport-to-hub lives in
 * SessionManager's Player.Respawn handler (corrective tp). Here we focus on
 * the penalty + bookkeeping + UX.
 *
 * Policy (locked in DESIGN.md §11):
 *   - Lose 10% of on-person `credits` (floor). Banked credits are safe.
 *   - No item loss (keepInventory:true is already set as a game rule).
 *   - No XP loss.
 *   - Increment deathCount.
 *
 * We do NOT cancel the death event — letting Bukkit's death flow run gives
 * us proper drops cleanup + respawn screen routing. We use the event as a
 * trigger to apply our penalty + bookkeeping.
 */
export class DeathManager {
  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {}

  install(): void {
    this.bridge.on(Events.Player.Death, ({ player, killer }) => {
      const session = this.sessions.get(player.uuid);
      if (!session) return;

      const before = session.state.credits;
      const penalty = Math.floor(before * 0.1);
      session.state.credits = Math.max(0, before - penalty);
      session.state.deathCount += 1;
      session.markDirty();

      // Mortality message — title + chat. The respawn corrective-tp is
      // handled by SessionManager on Player.Respawn.
      const cause = killer?.name ?? "the void";
      void this.bridge.player
        .sendTitle({
          uuid: player.uuid,
          title: "<red><bold>YOU DIED",
          subtitle:
            penalty > 0
              ? `<gray>Lost <yellow>${penalty}<gray> credits to <white>${cause}`
              : `<gray>Killed by <white>${cause}`,
          fadeInTicks: 5,
          stayTicks: 60,
          fadeOutTicks: 15,
        })
        .catch(() => undefined);

      void this.bridge.events.chat.broadcast({
        text: `<gray>[</gray><red>DEATH</red><gray>]</gray> <yellow>${player.name}</yellow> <gray>fell to <white>${cause}</white></gray>`,
        format: "mini",
      });

      log.info(
        "Death",
        `${player.name} -${penalty}c (now ${session.state.credits}) by ${cause}`,
      );

      // Ensure they respawn somewhere sane in voidborn. We rely on the
      // doImmediateRespawn game rule + SessionManager's Respawn handler to
      // finish the journey to the hub.
      void this.bridge.player
        .teleport({
          uuid: player.uuid,
          location: {
            world: CONST.worldName,
            x: CONST.spawn.x,
            y: CONST.spawn.y,
            z: CONST.spawn.z,
          },
        })
        .catch(() => undefined);
    });
  }
}
