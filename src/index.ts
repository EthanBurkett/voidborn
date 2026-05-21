/**
 * Voidborn entry point.
 *
 * Boot order:
 *   1. Load config from env.
 *   2. Connect to Mongo and ensure indexes.
 *   3. Connect to TypeCraft bridge.
 *   4. Install SessionManager (subscribes to Player.Join / Quit).
 *   5. Register commands.
 *   6. Start the tick orchestrator with its subsystems.
 *   7. SIGINT → flush + close cleanly.
 *
 * Any failure in 1–3 aborts startup — we don't want to half-serve players.
 */

import { Bridge } from "typecraft";
import { closeMongo, connectMongo } from "./db/client";
import { PlayerRepo } from "./db/repos/PlayerRepo";
import { QuestRepo } from "./db/repos/QuestRepo";
import { WorldStateRepo } from "./db/repos/WorldStateRepo";
import { CONST, loadConfig } from "./config";
import { CombatManager } from "./combat/CombatManager";
import { DeathManager } from "./combat/DeathManager";
import { ShopMenu } from "./economy/ShopMenu";
import { MobSpawner } from "./entities/MobSpawner";
import { MobTracker } from "./entities/MobTracker";
import { MiningManager } from "./gathering/MiningManager";
import { NodeSpawner } from "./gathering/NodeSpawner";
import { log } from "./lib/log";
import { DialogueEngine } from "./npcs/DialogueEngine";
import { NpcSpawner } from "./npcs/NpcSpawner";
import { SessionManager } from "./players/SessionManager";
import { StatsManager } from "./players/StatsManager";
import { QuestTracker } from "./quests/QuestTracker";
import {
  Items,
  Mobs,
  Nodes,
  Npcs,
  Quests,
  Shops,
  Skills,
  Zones,
  validateCrossReferences,
} from "./registries";
import { TickOrchestrator } from "./tick";
import { installDispatch, registerCommands } from "./commands";
import { Hud } from "./ui/Hud";
import { SkillsMenu } from "./ui/SkillsMenu";
import { BlockProtection } from "./world/BlockProtection";
import { ensureVoidbornWorld } from "./world/WorldGenerator";
import { ZoneManager } from "./world/ZoneManager";

const config = loadConfig();
log.info("Boot", `tick=${config.tickMs}ms seed=${config.worldSeed}`);

// 0. Registries (synchronous, no I/O — just JSON parsing + zod validation).
validateCrossReferences();
log.info(
  "Boot",
  `registries: ${Skills.size()} skills, ${Items.size()} items, ${Mobs.size()} mobs, ${Zones.size()} zones, ${Npcs.size()} npcs, ${Shops.size()} shops, ${Quests.size()} quests, ${Nodes.size()} node types`,
);

// 1–2. Database.
await connectMongo(config.mongoUrl);
await PlayerRepo.createIndexes();
await QuestRepo.syncIndexes();
const worldState = await WorldStateRepo.load();
log.info(
  "Boot",
  `world state loaded: hub=${worldState.spawnHubBuilt ? "built" : "pending"}, npcs=${Object.keys(worldState.npcs).length}, skinned chunks=${worldState.chunksSkinned.length}`,
);

// 3. Bridge.
const bridge = new Bridge(config.websocketUrl, config.typecraftSecret);
await bridge.ready();
log.info("Boot", "bridge ready");

// 3b. World setup — MUST happen before sessions.install, because the join
// handler teleports players into the voidborn world (so the world has to
// exist first). Idempotent across boots.
await ensureVoidbornWorld(bridge);

// 4. Sessions.
const sessions = new SessionManager(bridge);
sessions.install();

// 5. World + combat subsystems.
const zoneManager = new ZoneManager(bridge, sessions);
const mobTracker = new MobTracker(bridge, sessions);
mobTracker.install();
const mobSpawner = new MobSpawner(bridge, mobTracker, sessions);
const stats = new StatsManager(bridge, sessions);
stats.install();
const combat = new CombatManager(bridge, sessions, mobTracker, stats);
combat.install();
const hud = new Hud(bridge, sessions);
const skillsMenu = new SkillsMenu(bridge, sessions);
skillsMenu.install();
// NB: BiomeOverlay is intentionally NOT installed — the custom
// VoidbornChunkGenerator paints zone-appropriate blocks at chunk creation
// time, so the runtime re-skinning system is redundant. Keep the file
// around for future per-chunk decoration features (ore-vein "node" blocks
// in Phase 8 etc.).
const protection = new BlockProtection(bridge);
protection.install();
const death = new DeathManager(bridge, sessions);
death.install();

// 5b. NPCs — spawn hub residents, wire dialogue/interaction, shops, quests.
const npcSpawner = new NpcSpawner(bridge);
await npcSpawner.ensureSpawned();
const dialogue = new DialogueEngine(bridge, sessions, npcSpawner);
dialogue.install();
const shopMenu = new ShopMenu(bridge, sessions);
shopMenu.install();
const quests = new QuestTracker(bridge, sessions, mobTracker, npcSpawner);
quests.install();

// Action handlers — invoked when a dialogue choice has goto: "action:<key>".
dialogue.registerAction("heal", async ({ bridge, playerUuid }) => {
  await bridge.player.heal({ uuid: playerUuid }).catch(() => undefined);
  await bridge.player
    .setFoodLevel({ uuid: playerUuid, amount: 20 })
    .catch(() => undefined);
  return { goto: null, toast: "<green>You're patched up.</green>" };
});
dialogue.registerAction("open_shop", async ({ playerUuid, args }) => {
  const shopId = args[0];
  if (!shopId) return { goto: null, toast: "<red>No shop id" };
  // Defer the open by one tick — DialogueEngine is about to close its menu
  // synchronously, and opening immediately races the close.
  setTimeout(() => void shopMenu.show(playerUuid, shopId), 100);
  return { goto: null };
});
dialogue.registerAction("start_quest", async ({ playerUuid, args }) => {
  const questId = args[0];
  if (!questId) return { goto: null, toast: "<red>No quest id" };
  const ok = await quests.start(playerUuid, questId);
  return {
    goto: null,
    toast: ok
      ? `<yellow>Quest accepted: ${questId}</yellow>`
      : `<gray>Couldn't start: ${questId}</gray>`,
  };
});

// 5c. Mining nodes — placed at world ready, mineable via right-click.
const nodeSpawner = new NodeSpawner(bridge);
await nodeSpawner.ensureSpawned();
const mining = new MiningManager(bridge, sessions, nodeSpawner);
mining.install();

// 6. Commands.
await registerCommands(bridge);
installDispatch(bridge, sessions, skillsMenu);

// 7. Tick.
const tick = new TickOrchestrator(config.tickMs);

tick.add({
  name: "zone-check",
  everyTicks: CONST.zoneEveryTicks,
  run: () => zoneManager.tick(),
});

tick.add({
  name: "mob-spawn",
  everyTicks: 5, // 1 Hz per-zone budget check
  run: () => mobSpawner.tick(),
});

tick.add({
  name: "mob-cull",
  everyTicks: 10, // 0.5 Hz idle-mob despawn sweep
  run: () => mobTracker.cullSweep(),
});

tick.add({
  name: "hud-refresh",
  everyTicks: CONST.hudEveryTicks,
  run: () => hud.refresh(),
});

tick.add({
  name: "mongo-flush",
  everyTicks: CONST.mongoFlushEveryTicks,
  run: async () => {
    const n = await sessions.flushDirty();
    if (n > 0) log.info("Tick", `flushed ${n} sessions`);
  },
});

tick.add({
  name: "session-heartbeat",
  everyTicks: 50, // every 10s
  run: () => {
    log.debug(
      "Tick",
      `${sessions.count()} online, ${mobTracker.total()} mobs`,
    );
  },
});

tick.start();

// 7. Graceful shutdown.
let shuttingDown = false;
const shutdown = async (sig: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info("Boot", `${sig} received — flushing & shutting down`);
  tick.stop();
  try {
    await hud.shutdown();
  } catch (e) {
    log.error("Boot", "hud shutdown failed", e);
  }
  try {
    await sessions.flushDirty();
  } catch (e) {
    log.error("Boot", "final flush failed", e);
  }
  try {
    await closeMongo();
  } catch {}
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

log.info("Boot", "Voidborn online — connect to Paper and join to test");
