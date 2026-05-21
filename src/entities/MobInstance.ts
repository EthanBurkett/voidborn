import type { Minecraft, UUID } from "typecraft/types";
import type { MobDef } from "../registries/schemas";

/**
 * Runtime state for a live mob spawned by the spawner. The Bukkit entity
 * with `uuid` is the visual representation; we hold the authoritative HP
 * and route death credit.
 */
export interface MobInstance {
  uuid: UUID;
  defId: string;
  def: MobDef;
  /** Zone this mob was spawned in — used for despawn culling and per-zone caps. */
  zoneId: string;
  /** Authoritative HP. Mutated by CombatManager on hits. */
  hp: number;
  /** Wall-clock millis of spawn. Lets despawn loop apply a min-age. */
  spawnedAt: number;
  /**
   * UUID of the last entity (usually a player) that damaged this mob.
   * Drives kill-credit when Entity.Death fires.
   */
  lastAttacker: UUID | null;
  /** Last known location, cached from spawn + Entity.Damage payloads. */
  lastLocation: Minecraft.Location;
  /** UUID of the TextDisplay nameplate mounted on this mob, if any. */
  nameplateUuid: UUID | null;
}
