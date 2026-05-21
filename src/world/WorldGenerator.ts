import type { Bridge } from "typecraft";
import { WorldStateRepo } from "../db/repos/WorldStateRepo";
import { CONST } from "../config";
import { log } from "../lib/log";
import { buildSpawnHub } from "./SpawnHub";

/**
 * Ensures the dedicated `voidborn` world exists and is configured before
 * any player joins. Run once at boot, BEFORE bridge event subscriptions
 * start dispatching join handlers.
 *
 * Behavior:
 *   - If voidborn doesn't exist: create as FLAT, set game rules, set spawn,
 *     mark for hub construction.
 *   - If it exists already: leave terrain alone, but re-apply game rules
 *     (idempotent, cheap, and recovers from manual edits via /gamerule).
 *   - Hub build happens once, tracked via worldState.spawnHubBuilt.
 */
export async function ensureVoidbornWorld(bridge: Bridge): Promise<void> {
  const name = CONST.worldName;
  const { exists } = await bridge.world.exists({ name });

  if (!exists) {
    log.info(
      "World",
      `'${name}' does not exist — generating with custom 'voidborn' ChunkGenerator`,
    );
    const res = await bridge.world.create({
      name,
      environment: "NORMAL",
      // `type` is irrelevant once a custom generator is supplied — the
      // generator owns terrain end-to-end. We pass NORMAL just to give
      // Bukkit's WorldCreator a valid placeholder.
      type: "NORMAL",
      generateStructures: false,
      generator: "voidborn",
    });
    log.info("World", `created '${res.name}' (seed=${res.seed})`);
  } else {
    log.info("World", `'${name}' already exists — using as-is`);
    // Note: on subsequent server boots Paper auto-loads the voidborn world
    // and resolves our generator via TypeCraft's getDefaultWorldGenerator
    // override. No re-create needed.
  }

  // Game rules — idempotent. We re-apply every boot in case someone toggled
  // them in-game.
  const rules: Array<[string, boolean | number]> = [
    ["mobGriefing", false], // mobs can't break our overlay blocks
    ["doMobSpawning", false], // we own mob spawning
    ["doFireTick", false], // no random fire spread on overlay flammables
    ["keepInventory", true], // death penalty is credits, not items
    ["doImmediateRespawn", true], // skip the death screen
    ["announceAdvancements", false], // less chat spam
    ["doWeatherCycle", true],
    ["doDaylightCycle", true],
    ["randomTickSpeed", 0], // no crop growth, no leaf decay — we control the world
  ];
  await Promise.allSettled(
    rules.map(([rule, value]) =>
      bridge.world.setGameRule({ world: name, rule, value })
    )
  );

  // Spawn coords. Bukkit uses int for setSpawnLocation; our config has 0.5
  // offsets for player-centered placement, but the world spawn itself is
  // block-aligned. Round down.
  await bridge.world.setSpawnLocation({
    world: name,
    x: Math.floor(CONST.spawn.x),
    y: Math.floor(CONST.spawn.y),
    z: Math.floor(CONST.spawn.z),
  });

  // Hub build — once.
  const state = await WorldStateRepo.load();
  if (!state.spawnHubBuilt) {
    log.info("World", "building spawn hub (first boot)");
    await buildSpawnHub(bridge, name);
    await WorldStateRepo.markSpawnHubBuilt();
    log.info("World", "spawn hub complete");
  }
}
