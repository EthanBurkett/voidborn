import type { Bridge } from "typecraft";
import { Events, type Minecraft, type UUID } from "typecraft/types";
import { horizontalDist } from "../lib/math";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Mobs } from "../registries";
import type { MobDef } from "../registries/schemas";
import type { MobInstance } from "./MobInstance";
import { removeNameplate } from "./Nameplate";

const DESPAWN_RADIUS = 80;
const DESPAWN_MIN_AGE_MS = 5_000;
const DESPAWN_GRACE_MS = 15_000;

/**
 * Owns the live-mob registry. Routes Entity.Damage / Entity.Death to the
 * right MobInstance, exposes counts per zone for the spawner, runs the
 * despawn-culling sweep on the tick.
 *
 * Death routing fires `onDeath` callbacks registered by CombatManager —
 * we keep the death-effects (XP, drops) out of this module so it stays
 * focused on lifecycle.
 */
export type DeathHandler = (mob: MobInstance, killerUuid: UUID | null) => void | Promise<void>;

export class MobTracker {
  private readonly byUuid = new Map<UUID, MobInstance>();
  /** Count of live mobs per zone id — kept in sync with byUuid. */
  private readonly countByZone = new Map<string, number>();
  /** Wall-clock millis of last "near a player" check per mob. */
  private readonly lastNearAt = new Map<UUID, number>();
  private deathHandlers: DeathHandler[] = [];

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {}

  install(): void {
    // Death routing — single source of truth. CombatManager registers a
    // handler that pays out XP + drops. We subscribe with `cancellable:true`
    // and always return {cancel:true} so Bukkit doesn't ALSO drop vanilla
    // loot and XP on top of our custom drop table.
    this.bridge.on(
      Events.Entity.Death,
      ({ entity, killer }) => {
        const mob = this.byUuid.get(entity.uuid);
        if (!mob) return; // not ours — let vanilla resolve normally
        this.untrack(mob);
        // Clean up the floating nameplate (passenger entities don't always
        // despawn cleanly with their carrier).
        if (mob.nameplateUuid) {
          void removeNameplate(this.bridge, mob.nameplateUuid);
        }
        const killerUuid = killer?.uuid ?? mob.lastAttacker;
        // Fire-and-forget every death handler. The cancellable reply is on
        // the hot path (Bukkit main thread is blocked); each handler does
        // RPC work (give item, send title, particles) and must NOT delay the
        // cancel. Errors are logged on the trailing promise.
        for (const h of this.deathHandlers) {
          void Promise.resolve(h(mob, killerUuid)).catch((e) =>
            log.warn("Mob", `death handler threw for ${mob.defId}`, e)
          );
        }
        return { cancel: true };
      },
      { cancellable: true, deadlineMs: 50 }
    );

    // Track attacker UUIDs so kill credit survives DoT and projectile cases.
    this.bridge.on(Events.Entity.Damage, ({ entity, attacker, attackerShooter }) => {
      const mob = this.byUuid.get(entity.uuid);
      if (!mob) return;
      const attackerUuid = attackerShooter?.uuid ?? attacker?.uuid ?? null;
      if (attackerUuid) mob.lastAttacker = attackerUuid;
      if (entity.location) mob.lastLocation = entity.location;
    });
  }

  onDeath(handler: DeathHandler): void {
    this.deathHandlers.push(handler);
  }

  track(mob: MobInstance): void {
    this.byUuid.set(mob.uuid, mob);
    this.countByZone.set(mob.zoneId, (this.countByZone.get(mob.zoneId) ?? 0) + 1);
    this.lastNearAt.set(mob.uuid, Date.now());
  }

  get(uuid: UUID): MobInstance | undefined {
    return this.byUuid.get(uuid);
  }

  /** Live count for a zone — used by MobSpawner to enforce caps. */
  liveInZone(zoneId: string): number {
    return this.countByZone.get(zoneId) ?? 0;
  }

  total(): number {
    return this.byUuid.size;
  }

  defOf(mob: MobInstance): MobDef {
    return mob.def;
  }

  private untrack(mob: MobInstance): void {
    this.byUuid.delete(mob.uuid);
    this.lastNearAt.delete(mob.uuid);
    const cur = this.countByZone.get(mob.zoneId) ?? 0;
    if (cur <= 1) this.countByZone.delete(mob.zoneId);
    else this.countByZone.set(mob.zoneId, cur - 1);
  }

  /**
   * Despawn-culling sweep. For each tracked mob, check if any online player
   * is within DESPAWN_RADIUS. If none for DESPAWN_GRACE_MS, kill the entity
   * — but only after DESPAWN_MIN_AGE_MS so we don't immediately undo a
   * just-spawned mob in a quiet zone.
   *
   * Cheap: works purely off cached session locations.
   */
  async cullSweep(): Promise<void> {
    if (this.byUuid.size === 0) return;
    const now = Date.now();
    const playerLocs: Minecraft.Location[] = [];
    for (const s of this.sessions.all()) {
      if (s.lastLocation) playerLocs.push(s.lastLocation);
    }

    const toRemove: MobInstance[] = [];
    for (const mob of this.byUuid.values()) {
      if (now - mob.spawnedAt < DESPAWN_MIN_AGE_MS) continue;

      // Is any player nearby in the same world?
      const loc = mob.lastLocation;
      const nearby = playerLocs.some(
        (p) => p.world === loc.world && horizontalDist(p, loc) <= DESPAWN_RADIUS
      );
      if (nearby) {
        this.lastNearAt.set(mob.uuid, now);
        continue;
      }
      const lastNear = this.lastNearAt.get(mob.uuid) ?? now;
      if (now - lastNear > DESPAWN_GRACE_MS) toRemove.push(mob);
    }

    if (toRemove.length === 0) return;
    await Promise.allSettled(
      toRemove.map(async (mob) => {
        if (mob.nameplateUuid) {
          await removeNameplate(this.bridge, mob.nameplateUuid);
        }
        try {
          await this.bridge.entity.remove({ uuid: mob.uuid });
        } catch {}
        this.untrack(mob);
      })
    );
    log.debug("Mob", `culled ${toRemove.length} idle mobs`);
  }

  /** Helper for the spawner: locate the mob def by id with a useful error. */
  static defById(id: string): MobDef {
    const def = Mobs.get(id);
    if (!def) throw new Error(`unknown mob id '${id}'`);
    return def;
  }
}
