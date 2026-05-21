import type { Bridge } from "typecraft";
import { Events, type UUID } from "typecraft/types";
import { log } from "../lib/log";
import { computeStats, type PlayerStats } from "./PlayerStats";
import type { SessionManager } from "./SessionManager";

/**
 * Applies derived `PlayerStats` to the running Bukkit player via attribute
 * ops. Re-runs on:
 *   - Player.Join (after session loaded)
 *   - Level-up (called explicitly by CombatManager / xp gainers)
 *   - /voidborn restat admin command
 *
 * Crit chance + crit damage live in our domain (consumed by the damage
 * formula) — Bukkit has no native attributes for those. The rest map to
 * Bukkit attributes 1:1.
 */
export class StatsManager {
  /** Cache of last-applied stats per player. Avoids redundant RPCs. */
  private readonly applied = new Map<UUID, PlayerStats>();

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {}

  install(): void {
    this.bridge.on(Events.Player.Join, async ({ player }) => {
      // Sessions populate from PlayerRepo asynchronously on Join; defer a
      // tick so we read the loaded state, not the not-yet-present session.
      setTimeout(() => void this.refresh(player.uuid).catch(() => undefined), 200);
    });
    this.bridge.on(Events.Player.Quit, ({ player }) => {
      this.applied.delete(player.uuid);
    });
  }

  /** Recompute and push to Bukkit. Idempotent; bails out if nothing changed. */
  async refresh(uuid: UUID): Promise<PlayerStats | null> {
    const session = this.sessions.get(uuid);
    if (!session) return null;
    const stats = computeStats(session.state);
    const prev = this.applied.get(uuid);
    if (prev && shallowEqual(prev, stats)) return stats;

    await Promise.allSettled([
      this.bridge.player.setAttribute({
        uuid,
        attribute: "max_health",
        value: stats.maxHp,
      }),
      this.bridge.player.setAttribute({
        uuid,
        attribute: "attack_damage",
        value: stats.attackDamage,
      }),
      this.bridge.player.setAttribute({
        uuid,
        attribute: "attack_speed",
        value: stats.attackSpeed,
      }),
      this.bridge.player.setAttribute({
        uuid,
        attribute: "armor",
        value: stats.armor,
      }),
      this.bridge.player.setAttribute({
        uuid,
        attribute: "movement_speed",
        value: stats.movementSpeed,
      }),
    ]).then((results) => {
      for (const r of results) {
        if (r.status === "rejected") {
          log.warn("Stats", `attribute apply rejected: ${String(r.reason)}`);
        }
      }
    });

    this.applied.set(uuid, stats);
    return stats;
  }

  /** Read-only accessor for the last computed stats (no RPC). */
  get(uuid: UUID): PlayerStats | null {
    return this.applied.get(uuid) ?? null;
  }
}

function shallowEqual(a: PlayerStats, b: PlayerStats): boolean {
  return (
    a.maxHp === b.maxHp &&
    a.attackDamage === b.attackDamage &&
    a.attackSpeed === b.attackSpeed &&
    a.armor === b.armor &&
    a.critChance === b.critChance &&
    a.critDamage === b.critDamage &&
    a.movementSpeed === b.movementSpeed
  );
}
