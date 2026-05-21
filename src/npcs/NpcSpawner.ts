import type { Bridge } from "typecraft";
import { TextDisplay } from "typecraft/classes/TextDisplay";
import type { Mobs as MobsId } from "typecraft/types/mobs";
import type { UUID } from "typecraft/types";
import { CONST } from "../config";
import { WorldStateRepo } from "../db/repos/WorldStateRepo";
import { log } from "../lib/log";
import { Npcs } from "../registries";
import type { NpcDef } from "../registries/schemas";

/**
 * Spawns the static NPCs defined in `data/npcs.json` into the voidborn world.
 *
 * Design note (2026-05-12): we **wipe and respawn** every boot. The previous
 * "skip respawn if entity is still alive" path was problematic because the
 * persisted entity could be from a code-revision where its visuals / locking
 * are now wrong (e.g., a pre-Slowness villager that wanders), and we had no
 * way to upgrade in-place. A fresh spawn each boot guarantees current code is
 * authoritative. The cost is ~50ms of entity ops at boot, which is fine.
 *
 * To avoid orphan Display entities accumulating in the world, we:
 *   1. Persist the nameplate UUID alongside the entity UUID, and `Entity.remove`
 *      both on respawn.
 *   2. Also do a `Entity.getNearby` sweep at each NPC's location and remove
 *      any leftover TEXT_DISPLAY entities — a safety net for orphans from old
 *      code that didn't persist the nameplate.
 */
export class NpcSpawner {
  /** npcId → entity UUID. Populated on ensureSpawned(). */
  private readonly entityByNpcId = new Map<string, UUID>();

  constructor(private readonly bridge: Bridge) {}

  /**
   * Wipe any previous NPC entities + nameplates and spawn fresh from registry.
   * Idempotent across restarts.
   */
  async ensureSpawned(): Promise<void> {
    const state = await WorldStateRepo.load();

    for (const npc of Npcs.list()) {
      const prev = state.npcs[npc.id];
      await this.cleanupPrevious(npc, prev);
      await this.spawnOne(npc).catch((e) =>
        log.error("Npc", `failed to spawn '${npc.id}'`, e),
      );
    }
    log.info("Npc", `${this.entityByNpcId.size} NPCs ready`);
  }

  /** Lookup: which NPC id owns this entity uuid? Used by interaction routing. */
  npcIdForEntity(entityUuid: UUID): string | null {
    for (const [npcId, uuid] of this.entityByNpcId) {
      if (uuid === entityUuid) return npcId;
    }
    return null;
  }

  /** Read-only view of the npcId → entityUuid mapping. */
  entries(): IterableIterator<[string, UUID]> {
    return this.entityByNpcId.entries();
  }

  private async cleanupPrevious(
    npc: NpcDef,
    prev?: {
      entityUuid: string;
      nameplateUuid?: string;
      world: string;
      x: number;
      y: number;
      z: number;
    },
  ): Promise<void> {
    // Remove the persisted entity + nameplate first (precise cleanup).
    if (prev?.entityUuid) {
      await this.bridge.entity
        .remove({ uuid: prev.entityUuid as UUID })
        .catch(() => undefined);
    }
    if (prev?.nameplateUuid) {
      await this.bridge.entity
        .remove({ uuid: prev.nameplateUuid as UUID })
        .catch(() => undefined);
    }

    // Safety-net: sweep nearby TEXT_DISPLAY entities. This catches orphans
    // from older code that didn't persist nameplate UUIDs. Radius of 3 blocks
    // is generous enough to cover passenger drift, tight enough to not snag
    // unrelated displays.
    try {
      const { entities } = await this.bridge.entity.getNearby({
        location: {
          world: CONST.worldName,
          x: npc.location.x + 0.5,
          y: npc.location.y + 1,
          z: npc.location.z + 0.5,
        },
        radius: 4,
      });
      for (const e of entities) {
        if (e.type === "TEXT_DISPLAY" || e.type === "VILLAGER") {
          // Match on type — anything else nearby (mobs, players) we leave alone.
          // We sweep VILLAGER too in case the NPC entity itself drifted but our
          // persisted UUID is stale.
          if (prev?.entityUuid && e.uuid === prev.entityUuid) continue; // already removed
          await this.bridge.entity
            .remove({ uuid: e.uuid })
            .catch(() => undefined);
        }
      }
    } catch {
      // getNearby fails if the chunk isn't loaded; not fatal.
    }
  }

  private async spawnOne(npc: NpcDef): Promise<void> {
    const loc = {
      world: CONST.worldName,
      x: npc.location.x + 0.5, // center on block
      y: npc.location.y,
      z: npc.location.z + 0.5,
      ...(npc.location.yaw !== undefined ? { yaw: npc.location.yaw } : {}),
      ...(npc.location.pitch !== undefined
        ? { pitch: npc.location.pitch }
        : {}),
    };

    const { entityUuid } = await this.bridge.entity.spawn({
      type: npc.baseType as MobsId.ID,
      ...loc,
    });

    // Lock the entity in place + protect it. Villagers in particular keep
    // drifting even with setAI(false) due to vanilla pathing residue, so we
    // ALSO pin them with a permanent max-amplifier Slowness effect (which
    // clamps movement speed at zero internally).
    await Promise.allSettled([
      this.bridge.entity.setNoAI({ uuid: entityUuid, value: true }),
      this.bridge.entity.setInvulnerable({ uuid: entityUuid, value: true }),
      this.bridge.entity.setGlowing({ uuid: entityUuid, value: npc.glowing }),
      this.bridge.entity.addPotionEffect({
        uuid: entityUuid,
        effect: {
          type: "SLOWNESS",
          durationTicks: Number.MAX_SAFE_INTEGER,
          amplifier: 250,
          ambient: true,
          particles: false,
          icon: false,
        },
      }),
    ]);

    // Build the floating nameplate. Two lines: display name + subtitle (if any).
    // Translation y=1.8 sits text just above the villager's head (~1.95 tall).
    // Empirically tuned: 1.4 lands at body-middle, 2.4 floats too high.
    const lines = npc.subtitle
      ? `${npc.displayName}\n${npc.subtitle}`
      : npc.displayName;
    let nameplateUuid: UUID | undefined;
    try {
      const display = await TextDisplay.create(this.bridge, {
        location: { ...loc },
        text: lines,
        billboard: "CENTER",
        viewRange: 48,
        shadowed: true,
        seeThrough: false,
        scale: 0.8,
        translation: { x: 0, y: 0.5, z: 0 },
        backgroundColor: 0x4000_0000,
      });
      const { ok } = await this.bridge.entity
        .addPassenger({ carrier: entityUuid, passenger: display.uuid })
        .catch(() => ({ ok: false }));
      if (ok) {
        nameplateUuid = display.uuid;
      } else {
        // Mount failed; tidy up the orphaned display.
        await display.remove().catch(() => undefined);
      }
    } catch (e) {
      log.warn("Npc", `nameplate failed for ${npc.id}`, e);
    }

    this.entityByNpcId.set(npc.id, entityUuid);
    await WorldStateRepo.setNpc(npc.id, {
      entityUuid,
      ...(nameplateUuid ? { nameplateUuid } : {}),
      world: CONST.worldName,
      x: npc.location.x,
      y: npc.location.y,
      z: npc.location.z,
    });
    log.info(
      "Npc",
      `spawned '${npc.id}' @ ${npc.location.x},${npc.location.y},${npc.location.z}`,
    );
  }
}
