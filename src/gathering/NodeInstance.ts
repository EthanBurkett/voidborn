import type { Minecraft, UUID } from "typecraft/types";
import type { NodeDef } from "../registries/schemas";

/**
 * Runtime state for one mining node in the world. There are typically many
 * NodeInstances per NodeDef — each entry in def.positions becomes one
 * instance.
 */
export interface NodeInstance {
  /** Unique id for THIS instance, e.g. "rust_vein:0", "rust_vein:1". */
  instanceId: string;
  /** The node template. */
  def: NodeDef;
  /** Resolved world-space location, surface Y included. */
  location: Minecraft.Location;
  /** Active = visible + mineable; depleted = invisible, awaiting respawn. */
  state: "active" | "depleted" | "mining";
  /** ItemDisplay UUID when active — the visible 3D model. */
  itemDisplayUuid?: UUID;
  /**
   * INTERACTION entity UUID — Paper's invisible click-target. Display
   * entities have no hitbox, so we layer an Interaction on top for the
   * actual right-click pickup. Player.InteractEntity fires with THIS uuid.
   */
  interactionUuid?: UUID;
  /** TextDisplay nameplate UUID when active. */
  nameplateUuid?: UUID;
  /** Wall-clock millis when the node should respawn (depleted state only). */
  respawnAt?: number;
  /** UUID of the player currently mining this node, if any (mining state). */
  miningPlayerUuid?: UUID;
}
