import type { Bridge } from "typecraft";
import { TextDisplay } from "typecraft/classes/TextDisplay";
import type { UUID } from "typecraft/types";
import { CONST } from "../config";
import { log } from "../lib/log";
import { Nodes } from "../registries";
import type { NodeDef } from "../registries/schemas";
import type { NodeInstance } from "./NodeInstance";

/**
 * Spawns mining-node visuals across the world at boot.
 *
 * For each NodeDef, iterates `positions` and creates one NodeInstance:
 *   1. Resolves surface Y via `World.getHighestBlock`.
 *   2. Optionally places a `groundMaterial` block at the surface (deposit
 *      look). BlockProtection makes it unbreakable; mining cycles through
 *      the ItemDisplay, not the block.
 *   3. Spawns an `ItemDisplay` floating slightly above the surface, holding
 *      `displayMaterial` as the 3D model. Billboard CENTER so it always faces
 *      the player.
 *   4. Spawns a `TextDisplay` above the item showing the node's display name.
 *
 * Holds the registry of instances in `instancesByDisplayUuid` so the
 * MiningManager can resolve a clicked ItemDisplay → NodeInstance in O(1).
 */
export class NodeSpawner {
  /**
   * Any entity UUID associated with a node → the node. Indexed for BOTH the
   * visible ItemDisplay AND the invisible Interaction click-target so the
   * MiningManager can resolve a click to a node regardless of which entity
   * the event names.
   */
  private readonly byEntityUuid = new Map<UUID, NodeInstance>();
  /** Full list (active or depleted). */
  private readonly instances: NodeInstance[] = [];

  constructor(private readonly bridge: Bridge) {}

  async ensureSpawned(): Promise<void> {
    let count = 0;
    for (const def of Nodes.list()) {
      for (let i = 0; i < def.positions.length; i++) {
        const pos = def.positions[i];
        if (!pos) continue;
        const inst = await this.materializeOne(def, pos, i).catch((e) => {
          log.warn("Node", `failed to spawn ${def.id}#${i}`, e);
          return null;
        });
        if (inst) {
          this.instances.push(inst);
          count++;
        }
      }
    }
    log.info("Node", `${count} mining nodes placed`);
  }

  /**
   * Fast lookup for MiningManager: did the player click a node?
   *
   * Returns the node whether the clicked entity is the visible ItemDisplay
   * or the invisible Interaction hitbox — both are mapped on spawn.
   */
  resolveByEntityUuid(uuid: UUID): NodeInstance | null {
    return this.byEntityUuid.get(uuid) ?? null;
  }

  list(): readonly NodeInstance[] {
    return this.instances;
  }

  /**
   * Take a node out of the world for mining. Caller (MiningManager) is
   * expected to call `restoreActive` or `scheduleRespawn` to bring it back.
   */
  async setDepleted(inst: NodeInstance, respawnSeconds: number): Promise<void> {
    inst.state = "depleted";
    inst.miningPlayerUuid = undefined;
    if (inst.itemDisplayUuid) {
      this.byEntityUuid.delete(inst.itemDisplayUuid);
      await this.bridge.entity
        .remove({ uuid: inst.itemDisplayUuid })
        .catch(() => undefined);
      inst.itemDisplayUuid = undefined;
    }
    if (inst.interactionUuid) {
      this.byEntityUuid.delete(inst.interactionUuid);
      await this.bridge.entity
        .remove({ uuid: inst.interactionUuid })
        .catch(() => undefined);
      inst.interactionUuid = undefined;
    }
    if (inst.nameplateUuid) {
      await this.bridge.entity
        .remove({ uuid: inst.nameplateUuid })
        .catch(() => undefined);
      inst.nameplateUuid = undefined;
    }
    inst.respawnAt = Date.now() + respawnSeconds * 1000;
    setTimeout(() => {
      void this.respawn(inst).catch((e) =>
        log.warn("Node", `respawn failed for ${inst.instanceId}`, e),
      );
    }, respawnSeconds * 1000);
  }

  /** Re-materialize a depleted node back into the world. */
  private async respawn(inst: NodeInstance): Promise<void> {
    if (inst.state === "active") return; // double-respawn protection
    const next = await this.materializeOne(
      inst.def,
      { x: inst.location.x, z: inst.location.z },
      this.instances.indexOf(inst),
    );
    if (next) {
      inst.state = next.state;
      inst.itemDisplayUuid = next.itemDisplayUuid;
      inst.interactionUuid = next.interactionUuid;
      inst.nameplateUuid = next.nameplateUuid;
      inst.location = next.location;
      inst.respawnAt = undefined;
    }
  }

  /** Build a fresh NodeInstance at the given (x,z), querying surface y. */
  private async materializeOne(
    def: NodeDef,
    pos: { x: number; z: number },
    index: number,
  ): Promise<NodeInstance | null> {
    // 1. Force-load the chunk so subsequent ops see real terrain. Bukkit's
    //    getHighestBlockYAt auto-loads, but Display.create in an unloaded
    //    chunk would spawn an invisible (or unrendered) entity. Force-loading
    //    ALSO keeps the chunk resident so players always see the node.
    const cx = Math.floor(pos.x / 16);
    const cz = Math.floor(pos.z / 16);
    try {
      await this.bridge.world.loadChunk({
        world: CONST.worldName,
        chunkX: cx,
        chunkZ: cz,
        forceLoad: true,
      });
    } catch (e) {
      log.warn("Node", `chunk load failed for ${def.id}#${index}`, e);
      return null;
    }

    // 2. Resolve the surface Y now that the chunk has real terrain.
    let surfaceY: number;
    try {
      const res = await this.bridge.world.getHighestBlock({
        world: CONST.worldName,
        x: Math.floor(pos.x),
        z: Math.floor(pos.z),
      });
      surfaceY = res.y;
    } catch (e) {
      log.warn("Node", `getHighestBlock failed for ${def.id}#${index}`, e);
      return null;
    }

    // 3. Y placement: ground block AT surfaceY (replaces the procedural top
    //    block). ItemDisplay anchor at y=surfaceY+1.5 so the model floats
    //    fully above the ground block (top of block = surfaceY+1; with
    //    scale 0.7 the sprite ranges ~surfaceY+1.15..+1.85, clearly above).
    const location = {
      world: CONST.worldName,
      x: pos.x + 0.5,
      y: surfaceY + 1.5,
      z: pos.z + 0.5,
    };

    // Optional ground deposit block (visual anchor underneath the floating item).
    if (def.groundMaterial) {
      await this.bridge.world
        .setBlock({
          location: {
            world: CONST.worldName,
            x: Math.floor(pos.x),
            y: surfaceY,
            z: Math.floor(pos.z),
          },
          material: def.groundMaterial as never,
        })
        .catch(() => undefined);
    }

    // 3D mineral model (ItemDisplay). Slightly scaled-down so it reads as a
    // node rather than a full dropped item.
    let itemDisplayUuid: UUID | undefined;
    try {
      const res = await this.bridge.display.create({
        type: "ITEM",
        location,
        item: { material: def.displayMaterial as never, amount: 1 },
        billboard: "CENTER",
        viewRange: 64,
        shadowStrength: 0.5,
        shadowRadius: 0.4,
        scale: 0.7,
      });
      itemDisplayUuid = res.entityUuid;
    } catch (e) {
      log.warn("Node", `ItemDisplay failed for ${def.id}#${index}`, e);
      return null;
    }

    // Invisible click-target. Display entities have no hitbox, so a player's
    // right-click ray passes through them. Paper's INTERACTION entity is an
    // invisible hitbox that fires PlayerInteractEntityEvent on right-click.
    let interactionUuid: UUID | undefined;
    try {
      const res = await this.bridge.entity.spawn({
        type: "INTERACTION" as never,
        world: location.world,
        // Interaction's origin is its center-bottom; offset slightly so the
        // 1.5×1.5 box wraps the floating mineral.
        x: location.x,
        y: location.y - 0.7,
        z: location.z,
      });
      interactionUuid = res.entityUuid;
      await this.bridge.entity.setInteractionSize({
        uuid: interactionUuid,
        width: 1.5,
        height: 1.6,
        responsive: true,
      });
    } catch (e) {
      log.warn("Node", `Interaction spawn failed for ${def.id}#${index}`, e);
      // Roll back the ItemDisplay so we don't leak it.
      await this.bridge.entity
        .remove({ uuid: itemDisplayUuid })
        .catch(() => undefined);
      return null;
    }

    // Faint nameplate above the model.
    let nameplateUuid: UUID | undefined;
    try {
      const nameplate = await TextDisplay.create(this.bridge, {
        location: { ...location, y: location.y + 0.7 },
        text: def.displayName,
        billboard: "CENTER",
        viewRange: 32,
        shadowed: true,
        seeThrough: false,
        scale: 0.6,
        backgroundColor: 0x30_00_00_00,
      });
      nameplateUuid = nameplate.uuid;
    } catch {
      // nameplate is non-essential; node still works without it
    }

    const inst: NodeInstance = {
      instanceId: `${def.id}:${index}`,
      def,
      location,
      state: "active",
      itemDisplayUuid,
      interactionUuid,
      nameplateUuid,
    };
    // Map BOTH UUIDs so click-routing works regardless of which the event names.
    this.byEntityUuid.set(itemDisplayUuid, inst);
    this.byEntityUuid.set(interactionUuid, inst);
    return inst;
  }
}
