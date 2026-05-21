import type { Bridge } from "typecraft";
import { log } from "../lib/log";
import type { PlayerSession } from "../players/PlayerSession";
import type { SessionManager } from "../players/SessionManager";
import { Zones, zoneForLocation } from "../registries";
import type { ZoneDef } from "../registries/schemas";
import { ZoneBanner } from "../ui/ZoneBanner";

/**
 * Detects zone transitions for connected players.
 *
 * Runs on the tick orchestrator's "zone" cadence (default 1 Hz). For each
 * online session it reads the cached `lastLocation` (kept fresh by
 * SessionManager's Player.Move subscription) and computes the current zone
 * by horizontal distance from spawn. When the zone changes, it routes the
 * transition to ZoneBanner for player-facing feedback.
 *
 * No RPCs in the hot path — purely math over cached state. With 64
 * concurrent players this is microseconds per tick.
 */
export class ZoneManager {
  private readonly banner: ZoneBanner;

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {
    this.banner = new ZoneBanner(bridge);
  }

  /** Subsystem tick — call on whatever cadence is configured. */
  async tick(): Promise<void> {
    const transitions: Array<{
      session: PlayerSession;
      from: ZoneDef | null;
      to: ZoneDef;
    }> = [];

    for (const session of this.sessions.all()) {
      const loc = session.lastLocation;
      if (!loc) continue;
      const zone = zoneForLocation(loc);
      if (!zone) continue;
      const prevId = session.currentZoneId;
      if (prevId === zone.id) continue;
      const fromZone = prevId === null ? null : (Zones.get(prevId) ?? null);
      session.currentZoneId = zone.id;
      transitions.push({ session, from: fromZone, to: zone });
    }

    if (transitions.length === 0) return;

    // Fire banner side-effects in parallel; the bridge multiplexes by id.
    await Promise.allSettled(
      transitions.map(({ session, from, to }) =>
        this.banner.show(session.uuid, from, to).catch((e) => {
          log.warn("Zone", `banner failed for ${session.name}`, e);
        })
      )
    );

    for (const { session, from, to } of transitions) {
      log.info(
        "Zone",
        `${session.name}: ${from?.id ?? "(none)"} → ${to.id} (tier ${to.tier})`
      );
    }
  }

}
