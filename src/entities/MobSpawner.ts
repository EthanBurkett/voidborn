import type { Bridge } from "typecraft";
import type { Mobs as MobsId } from "typecraft/types/mobs";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Zones } from "../registries";
import type { ZoneDef } from "../registries/schemas";
import { MobTracker } from "./MobTracker";
import { createNameplate } from "./Nameplate";

/** Horizontal distance from a target player at which we spawn a new mob. */
const SPAWN_MIN_DIST = 15;
const SPAWN_MAX_DIST = 35;

/**
 * Per-zone mob spawner. Runs at 1 Hz: for each zone with at least one
 * player inside it AND room under the cap, spawns one mob from the zone's
 * roster near a random player.
 *
 * Spawn-cap is per-zone, not per-player. With 12 mobs in Rusted Plains and
 * 4 players in there, all 4 share the same 12 — not 48.
 */
export class MobSpawner {
  constructor(
    private readonly bridge: Bridge,
    private readonly tracker: MobTracker,
    private readonly sessions: SessionManager
  ) {}

  async tick(): Promise<void> {
    for (const zone of Zones.list()) {
      if (zone.mobIds.length === 0 || zone.maxMobsPerZone === 0) continue;
      await this.tickZone(zone);
    }
  }

  private async tickZone(zone: ZoneDef): Promise<void> {
    const live = this.tracker.liveInZone(zone.id);
    if (live >= zone.maxMobsPerZone) return;

    const inZone = this.sessions
      .all()
      .filter((s) => s.currentZoneId === zone.id && s.lastLocation);
    if (inZone.length === 0) return;

    // Pick a random in-zone player to spawn near.
    const targetIdx = Math.floor(Math.random() * inZone.length);
    const target = inZone[targetIdx];
    if (!target || !target.lastLocation) return;

    // Pick a random mob id from this zone's roster.
    const mobId = zone.mobIds[Math.floor(Math.random() * zone.mobIds.length)];
    if (!mobId) return;
    const def = MobTracker.defById(mobId);

    const loc = target.lastLocation;
    const angle = Math.random() * Math.PI * 2;
    const r = SPAWN_MIN_DIST + Math.random() * (SPAWN_MAX_DIST - SPAWN_MIN_DIST);
    const x = loc.x + Math.cos(angle) * r;
    const z = loc.z + Math.sin(angle) * r;

    try {
      // Resolve the surface Y at the spawn (x,z) — our hilly procedural
      // terrain means the player's Y is a bad proxy. Spawning at `loc.y + 1`
      // would have buried the mob inside a hill, where it'd suffocate
      // milliseconds later and the follow-up `addPassenger(nameplate)` call
      // would error with "carrier entity not found".
      let surfaceY = Math.floor(loc.y);
      try {
        const res = await this.bridge.world.getHighestBlock({
          world: loc.world,
          x: Math.floor(x),
          z: Math.floor(z),
        });
        surfaceY = res.y;
      } catch {
        // chunk not loaded — fall back to the player's y. Worst case the
        // spawn happens at a slightly off Y.
      }
      const spawnLoc = { world: loc.world, x, y: surfaceY + 1, z };
      // No `name:` — we replace the vanilla nameplate with a TextDisplay
      // mounted as a passenger (proper MiniMessage colors + HP bar).
      const { entityUuid } = await this.bridge.entity.spawn({
        type: def.baseType as MobsId.ID,
        ...spawnLoc,
      });

      // Apply tier flair AFTER spawn.
      if (def.glowing) {
        await this.bridge.entity
          .setGlowing({ uuid: entityUuid, value: true })
          .catch(() => undefined);
      }
      if (def.speed > 0) {
        await this.bridge.entity
          .addPotionEffect({
            uuid: entityUuid,
            effect: {
              type: "SPEED",
              durationTicks: 20 * 60 * 30,
              amplifier: def.speed,
            },
          })
          .catch(() => undefined);
      }
      // Stop undead mobs from burning in daylight. These are *our* mobs;
      // they don't play by zombie/skeleton rules. ~3.4 years of ticks.
      await this.bridge.entity
        .addPotionEffect({
          uuid: entityUuid,
          effect: {
            type: "FIRE_RESISTANCE",
            durationTicks: Number.MAX_SAFE_INTEGER,
            amplifier: 0,
            ambient: true,
            particles: false,
            icon: false,
          },
        })
        .catch(() => undefined);
      // Force max health to match our authoritative HP. Bukkit may default
      // a Zombie to 20 HP; our T2 has 70.
      await this.bridge.entity
        .setMaxHealth({ uuid: entityUuid, amount: def.maxHealth })
        .catch(() => undefined);
      await this.bridge.entity
        .setHealth({ uuid: entityUuid, amount: def.maxHealth })
        .catch(() => undefined);

      // Floating nameplate mounted on the mob.
      const nameplateUuid = await createNameplate(
        this.bridge,
        entityUuid,
        spawnLoc,
        def,
        def.maxHealth
      );

      this.tracker.track({
        uuid: entityUuid,
        defId: def.id,
        def,
        zoneId: zone.id,
        hp: def.maxHealth,
        spawnedAt: Date.now(),
        lastAttacker: null,
        lastLocation: spawnLoc,
        nameplateUuid,
      });
      if (process.env.LOG_TICK === "1") {
        log.debug("Spawner", `+${def.id} near ${target.name}`);
      }
    } catch (e) {
      log.warn("Spawner", `failed to spawn ${def.id} for ${target.name}`, e);
    }
  }
}
