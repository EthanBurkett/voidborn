import type { Bridge } from "typecraft";
import { Events } from "typecraft/types";
import { WorldStateRepo } from "../db/repos/WorldStateRepo";
import { chunkCoord } from "../lib/math";
import { log } from "../lib/log";
import { zoneForLocation } from "../registries";

/**
 * Lazy per-chunk biome reskin. Subscribes to Player.Move (which fires on
 * chunk crossings) and dispatches one `World.skinChunk` RPC per newly
 * entered chunk that hasn't been overlaid yet.
 *
 * State:
 *   - In-memory Set of "world:cx,cz" keys for the current process.
 *   - Persisted in MongoDB (WorldStateRepo) so chunks don't get reskinned
 *     across restarts (idempotent, but burns work).
 *
 * The seed converts the worldSeed string to a stable 64-bit number so noise
 * is reproducible per world across restarts.
 */
export class BiomeOverlay {
  private readonly skinned = new Set<string>();
  /** Chunks currently in-flight, dedupe simultaneous moves. */
  private readonly inflight = new Set<string>();
  private readonly seed: number;

  constructor(private readonly bridge: Bridge, worldSeed: string) {
    this.seed = hashSeed(worldSeed);
  }

  /** Load previously-skinned chunks from Mongo. Call once at boot. */
  async hydrateFromDb(): Promise<void> {
    const state = await WorldStateRepo.load();
    for (const key of state.chunksSkinned) this.skinned.add(key);
    log.info("Overlay", `loaded ${this.skinned.size} previously skinned chunks`);
  }

  install(): void {
    this.bridge.on(Events.Player.Move, ({ to }) => {
      // Fire-and-forget — we don't want to block Move event delivery.
      void this.maybeSkin(to.world, to.x, to.z).catch((e) =>
        log.warn("Overlay", "maybeSkin failed", e)
      );
    });
  }

  private async maybeSkin(world: string, x: number, z: number): Promise<void> {
    const [cx, cz] = chunkCoord(x, z);
    const key = `${world}:${cx},${cz}`;
    if (this.skinned.has(key) || this.inflight.has(key)) return;

    const zone = zoneForLocation({ x, z });
    if (!zone || zone.overlayRules.length === 0) return;

    this.inflight.add(key);
    try {
      const { blocksChanged } = await this.bridge.world.skinChunk({
        world,
        chunkX: cx,
        chunkZ: cz,
        rules: zone.overlayRules,
        seed: this.seed,
        scale: 0.05,
      });
      this.skinned.add(key);
      void WorldStateRepo.addSkinnedChunk(world, cx, cz).catch(() => undefined);
      if (process.env.LOG_TICK === "1") {
        log.debug(
          "Overlay",
          `${zone.id} ${world}:${cx},${cz} → ${blocksChanged} blocks`
        );
      }
    } catch (e) {
      // Don't poison the cache — let a retry happen on the next move.
      log.warn("Overlay", `skinChunk failed for ${zone.id} ${cx},${cz}`, e);
    } finally {
      this.inflight.delete(key);
    }
  }
}

/**
 * Hash a string seed to a 53-bit safe integer. We use simple FNV-1a — it's
 * not cryptographic, but it gives a stable spread for any seed string.
 */
function hashSeed(s: string): number {
  let h = 0xcbf29ce484222325n;
  const PRIME = 0x100000001b3n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * PRIME) & 0xffffffffffffffffn;
  }
  // Fit into JS safe int range (Bukkit uses a long, but JS bigint→number for
  // the JSON wire is fine here — Kotlin reads it as Long).
  return Number(h & 0x1fffffffffffffn);
}
