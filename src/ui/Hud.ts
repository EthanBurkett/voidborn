import type { Bridge } from "typecraft";
import { Bossbar } from "typecraft/classes/Bossbar";
import type { UUID } from "typecraft/types";
import { log } from "../lib/log";
import type { PlayerSession } from "../players/PlayerSession";
import type { SessionManager } from "../players/SessionManager";
import { Zones } from "../registries";
import { progressToNext } from "../skills/xpTable";

/**
 * Per-player HUD orchestrator.
 *
 * Maintains:
 *   - A persistent bossbar per player showing zone name + tier color.
 *   - A scoreboard sidebar showing credits / kills / skill progress.
 *
 * Refreshed by the tick orchestrator. Bossbar swaps colors only on zone
 * change; sidebar is rebuilt every refresh (cheap — 4-6 lines of strings).
 *
 * Bossbars are kept alive across reconnects by keying on session.uuid; the
 * Bossbar entry is destroyed on Player.Quit (SessionManager fires).
 */
export class Hud {
  /** Player UUID → bossbar for that player. */
  private readonly bars = new Map<UUID, Bossbar>();
  /** Last-rendered zone id per player — drives bossbar color/title updates. */
  private readonly lastZoneId = new Map<UUID, string>();

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {}

  /** Per-tick refresh — call from the tick orchestrator on the HUD divider. */
  async refresh(): Promise<void> {
    const sessions = this.sessions.all();
    if (sessions.length === 0) return;

    // Reap bossbars whose session is gone.
    for (const [uuid, bar] of this.bars) {
      if (!this.sessions.get(uuid)) {
        bar.destroy().catch(() => undefined);
        this.bars.delete(uuid);
        this.lastZoneId.delete(uuid);
      }
    }

    await Promise.allSettled(sessions.map((s) => this.refreshOne(s)));
  }

  private async refreshOne(session: PlayerSession): Promise<void> {
    const zone = session.currentZoneId
      ? Zones.get(session.currentZoneId)
      : null;
    if (!zone) return;

    // Bossbar.
    let bar = this.bars.get(session.uuid);
    if (!bar) {
      try {
        bar = await Bossbar.create(this.bridge, {
          title: `${zone.color}${zone.name}<gray> · tier ${zone.tier}`,
          progress: 1,
          color: zoneToBossbarColor(zone.tier),
          style: "PROGRESS",
        });
        await bar.addViewer(session.uuid);
        this.bars.set(session.uuid, bar);
        this.lastZoneId.set(session.uuid, zone.id);
        log.info("Hud", `bossbar attached to ${session.name} (zone=${zone.id})`);
      } catch (e) {
        // Hard-log on first failure (per session) so a stale typedcraft.jar
        // with missing ops is immediately visible. Subsequent failures are
        // throttled implicitly because once we cache a bar, we update it
        // instead of recreating.
        log.error(
          "Hud",
          `bossbar create FAILED for ${session.name} — check typedcraft.jar is fresh (Bossbar ops require Phase 3 build)`,
          e instanceof Error ? e.message : e
        );
      }
    } else if (this.lastZoneId.get(session.uuid) !== zone.id) {
      try {
        await bar.update({
          title: `${zone.color}${zone.name}<gray> · tier ${zone.tier}`,
          color: zoneToBossbarColor(zone.tier),
        });
        this.lastZoneId.set(session.uuid, zone.id);
      } catch (e) {
        log.warn("Hud", `bossbar update failed for ${session.name}`, e);
      }
    }

    // Sidebar — rebuild every refresh.
    await this.refreshSidebar(session, zone).catch((e) =>
      log.warn("Hud", `sidebar failed for ${session.name}`, e)
    );
  }

  private async refreshSidebar(
    session: PlayerSession,
    zone: import("../registries/schemas").ZoneDef
  ): Promise<void> {
    const s = session.state;
    const melee = s.skills["melee"] ?? { level: 1, xp: 0 };
    const meleeProgress = Math.round(progressToNext(melee.xp) * 100);

    const lines = [
      `<gray>━━━━━━━━━━━━━`,
      `${zone.color}${zone.name}`,
      `<gray>Credits: <white>${s.credits}</white>`,
      `<gray>Bank:    <white>${s.bankedCredits}</white>`,
      `<gray>Kills:   <white>${s.killCount}</white>`,
      `<gray>Deaths:  <white>${s.deathCount}</white>`,
      `<gray>━━━━━━━━━━━━━`,
      `<red>Melee</red>  L${melee.level}  ${meleeProgress}%`,
      s.pvpEnabled ? `<red>⚠ PvP flagged</red>` : `<green>● Safe</green>`,
    ];

    await this.bridge.scoreboard.show({
      uuid: session.uuid,
      title: "<gold><bold>VOIDBORN",
      lines,
    });
  }

  /** Destroy all bossbars cleanly. Called on shutdown. */
  async shutdown(): Promise<void> {
    await Promise.allSettled(
      [...this.bars.values()].map((b) => b.destroy().catch(() => undefined))
    );
    this.bars.clear();
    this.lastZoneId.clear();
  }
}

function zoneToBossbarColor(tier: number): "WHITE" | "YELLOW" | "PURPLE" | "RED" {
  if (tier <= 1) return "WHITE";
  if (tier <= 2) return "YELLOW";
  if (tier <= 3) return "PURPLE";
  return "RED";
}
