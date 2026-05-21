import type { Minecraft, UUID } from "typecraft/types";
import type { QuestStateDoc } from "../quests/QuestState";
import type { PlayerStateDoc } from "./PlayerState";

/**
 * Runtime per-player state. Wraps the persistent doc with non-serialized
 * runtime fields. Mutations flip `dirty` so the flush loop picks them up.
 */
export class PlayerSession {
  /** Marked true on every state mutation; cleared after Mongo flush. */
  private _dirty = false;

  /**
   * Latest known location of the player. Seeded on join, updated on every
   * Player.Move and Player.Respawn event. Used by ZoneManager, BiomeOverlay,
   * etc. without an RPC round-trip.
   */
  lastLocation: Minecraft.Location | null = null;

  /**
   * Cached current-zone id from ZoneManager's last sweep. ZoneManager owns
   * transitions — read this, don't mutate it.
   */
  currentZoneId: string | null = null;

  /**
   * In-memory cache of active quest states for this player, populated on
   * join and mutated by QuestTracker. Mongo is the source of truth; this
   * map is a hot-path cache so kill events don't trigger a DB query.
   */
  activeQuests = new Map<string, QuestStateDoc>();

  constructor(
    public readonly uuid: UUID,
    public state: PlayerStateDoc,
    public joinedAt: number = Date.now()
  ) {}

  get name(): string {
    return this.state.name;
  }

  get dirty(): boolean {
    return this._dirty;
  }

  /** Call after any mutation of `this.state`. */
  markDirty(): void {
    this._dirty = true;
  }

  clearDirty(): void {
    this._dirty = false;
  }

  /** Mutate credits on-person. Bypasses Mongo guard — caller is responsible. */
  addCredits(delta: number): void {
    this.state.credits = Math.max(0, this.state.credits + delta);
    this.markDirty();
  }

  /** Toggle PvP. Returns true on success, false if blocked by cooldown. */
  togglePvp(now: number): boolean {
    if (this.state.pvpEnabled) {
      // Disabling has a cooldown.
      if (now < this.state.pvpToggleAvailableAt) return false;
      this.state.pvpEnabled = false;
    } else {
      // Enabling is instant. Cooldown applies to the *next* disable.
      this.state.pvpEnabled = true;
      this.state.pvpToggleAvailableAt = now + 30_000;
    }
    this.markDirty();
    return true;
  }
}
