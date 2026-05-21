import { z } from "zod";
import itemsJson from "../data/items.json";
import mobsJson from "../data/mobs.json";
import npcsJson from "../data/npcs.json";
import skillsJson from "../data/skills.json";
import zonesJson from "../data/zones.json";
import salvageBrokerDialogue from "../data/dialogues/salvage_broker.json";
import synthVendorDialogue from "../data/dialogues/synth_vendor.json";
import questOfficerDialogue from "../data/dialogues/quest_officer.json";
import repairTechDialogue from "../data/dialogues/repair_tech.json";
import salvageBrokerShop from "../data/shops/salvage_broker.json";
import synthVendorShop from "../data/shops/synth_vendor.json";
import introSignalQuest from "../data/quests/intro_signal.json";
import rustVeinNode from "../data/nodes/rust_vein.json";
import shardClusterNode from "../data/nodes/shard_cluster.json";
import reactorCapacitorNode from "../data/nodes/reactor_capacitor.json";
import { log } from "../lib/log";
import {
  DialogueTreeSchema,
  ItemSchema,
  MobSchema,
  NodeSchema,
  NpcSchema,
  QuestSchema,
  ShopSchema,
  SkillSchema,
  ZoneSchema,
  type DialogueTree,
  type ItemDef,
  type MobDef,
  type NodeDef,
  type NpcDef,
  type QuestDef,
  type ShopDef,
  type SkillDef,
  type ZoneDef,
} from "./schemas";

/**
 * In-memory registries for all static game content.
 *
 * All four sources parse + validate via zod at boot. A malformed entry throws
 * with the offending path. Once loaded, registries are immutable; lookups are
 * O(1) via Map.
 *
 * Cross-references (e.g. mob.drops[].itemId, zone.mobIds, mob.zones) are
 * resolved post-load and inconsistencies logged as warnings — they don't
 * abort boot, but they're loud.
 */
class Registry<T extends { id: string }> {
  private readonly byId = new Map<string, T>();
  private readonly all: T[];

  constructor(items: T[]) {
    for (const it of items) {
      if (this.byId.has(it.id)) {
        throw new Error(`duplicate id: ${it.id}`);
      }
      this.byId.set(it.id, it);
    }
    this.all = items;
  }

  get(id: string): T | undefined {
    return this.byId.get(id);
  }
  require(id: string): T {
    const v = this.byId.get(id);
    if (!v) throw new Error(`missing registry entry: ${id}`);
    return v;
  }
  has(id: string): boolean {
    return this.byId.has(id);
  }
  list(): readonly T[] {
    return this.all;
  }
  size(): number {
    return this.all.length;
  }
}

function parseAll<T>(arr: unknown, schema: z.ZodType<T>, label: string): T[] {
  if (!Array.isArray(arr)) {
    throw new Error(`${label} JSON root must be an array`);
  }
  return arr.map((entry, i) => {
    const r = schema.safeParse(entry);
    if (!r.success) {
      throw new Error(`${label}[${i}]: ${r.error.issues[0]?.message ?? "invalid"}`);
    }
    return r.data;
  });
}

export const Skills = new Registry<SkillDef>(
  parseAll(skillsJson, SkillSchema, "skills")
);
export const Items = new Registry<ItemDef>(
  parseAll(itemsJson, ItemSchema, "items")
);
export const Mobs = new Registry<MobDef>(parseAll(mobsJson, MobSchema, "mobs"));
export const Zones = new Registry<ZoneDef>(
  // Sort so zone-for-distance lookup can rely on order, smallest first.
  parseAll(zonesJson, ZoneSchema, "zones").sort(
    (a, b) => a.minRadius - b.minRadius
  )
);
export const Npcs = new Registry<NpcDef>(parseAll(npcsJson, NpcSchema, "npcs"));

/**
 * Dialogue trees, indexed by `npcId`. Each NPC owns one tree, loaded from
 * its own JSON file so authors can edit one tree at a time without merge
 * conflicts. To add a new NPC + tree:
 *   1. Add to data/npcs.json.
 *   2. Create data/dialogues/<npcId>.json.
 *   3. Add the import + entry to `dialogueSources` below.
 */
const dialogueSources: unknown[] = [
  salvageBrokerDialogue,
  synthVendorDialogue,
  questOfficerDialogue,
  repairTechDialogue,
];
const parsedDialogues: DialogueTree[] = dialogueSources.map((src, i) => {
  const r = DialogueTreeSchema.safeParse(src);
  if (!r.success) {
    throw new Error(
      `dialogue source[${i}]: ${r.error.issues[0]?.message ?? "invalid"}`
    );
  }
  return r.data;
});
/** Indexed lookup by npcId — there's exactly one tree per NPC. */
export const Dialogues = new Map<string, DialogueTree>(
  parsedDialogues.map((d) => [d.npcId, d])
);

// -------- Shops --------

const shopSources: unknown[] = [salvageBrokerShop, synthVendorShop];
const parsedShops: ShopDef[] = shopSources.map((src, i) => {
  const r = ShopSchema.safeParse(src);
  if (!r.success) {
    throw new Error(`shop[${i}]: ${r.error.issues[0]?.message ?? "invalid"}`);
  }
  return r.data;
});
export const Shops = new Registry<ShopDef>(parsedShops);

// -------- Quests --------

const questSources: unknown[] = [introSignalQuest];
const parsedQuests: QuestDef[] = questSources.map((src, i) => {
  const r = QuestSchema.safeParse(src);
  if (!r.success) {
    throw new Error(`quest[${i}]: ${r.error.issues[0]?.message ?? "invalid"}`);
  }
  return r.data;
});
export const Quests = new Registry<QuestDef>(parsedQuests);

// -------- Mining nodes --------

const nodeSources: unknown[] = [rustVeinNode, shardClusterNode, reactorCapacitorNode];
const parsedNodes: NodeDef[] = nodeSources.map((src, i) => {
  const r = NodeSchema.safeParse(src);
  if (!r.success) {
    throw new Error(`node[${i}]: ${r.error.issues[0]?.message ?? "invalid"}`);
  }
  return r.data;
});
export const Nodes = new Registry<NodeDef>(parsedNodes);

/**
 * Run cross-reference checks. Call once after the registries import resolves.
 * Logs warnings only; does NOT throw — content authors should be able to
 * iterate even with dangling references.
 */
export function validateCrossReferences(): void {
  for (const mob of Mobs.list()) {
    for (const drop of mob.drops) {
      if (!Items.has(drop.itemId)) {
        log.warn("Registry", `mob '${mob.id}' drops unknown item '${drop.itemId}'`);
      }
    }
    for (const zoneId of mob.zones) {
      if (!Zones.has(zoneId)) {
        log.warn("Registry", `mob '${mob.id}' lists unknown zone '${zoneId}'`);
      }
    }
    for (const skillId of Object.keys(mob.xpAward)) {
      if (!Skills.has(skillId)) {
        log.warn("Registry", `mob '${mob.id}' awards unknown skill '${skillId}'`);
      }
    }
  }
  for (const zone of Zones.list()) {
    for (const mobId of zone.mobIds) {
      if (!Mobs.has(mobId)) {
        log.warn("Registry", `zone '${zone.id}' lists unknown mob '${mobId}'`);
      }
    }
  }
  for (const shop of Shops.list()) {
    for (const offer of [...shop.forSale, ...shop.buybacks]) {
      if (!Items.has(offer.itemId)) {
        log.warn("Registry", `shop '${shop.id}' references unknown item '${offer.itemId}'`);
      }
      if (offer.minLevel && !Skills.has(offer.minLevel.skill)) {
        log.warn("Registry", `shop '${shop.id}' references unknown skill '${offer.minLevel.skill}'`);
      }
    }
  }
  for (const quest of Quests.list()) {
    if (!Npcs.has(quest.giver)) {
      log.warn("Registry", `quest '${quest.id}' giver '${quest.giver}' not in NPC registry`);
    }
    for (const step of quest.steps) {
      if (step.kind === "mobKill" && !Mobs.has(step.mobId)) {
        log.warn("Registry", `quest '${quest.id}' step '${step.id}' targets unknown mob '${step.mobId}'`);
      }
      if (step.kind === "talkTo" && !Npcs.has(step.npcId)) {
        log.warn("Registry", `quest '${quest.id}' step '${step.id}' targets unknown npc '${step.npcId}'`);
      }
      if (step.kind === "collectItem" && !Items.has(step.itemId)) {
        log.warn("Registry", `quest '${quest.id}' step '${step.id}' targets unknown item '${step.itemId}'`);
      }
    }
    for (const xp of quest.rewards.xp) {
      if (!Skills.has(xp.skill)) {
        log.warn("Registry", `quest '${quest.id}' rewards unknown skill '${xp.skill}'`);
      }
    }
    for (const r of quest.rewards.items) {
      if (!Items.has(r.itemId)) {
        log.warn("Registry", `quest '${quest.id}' rewards unknown item '${r.itemId}'`);
      }
    }
  }

  for (const node of Nodes.list()) {
    if (!Skills.has(node.skill)) {
      log.warn("Registry", `node '${node.id}' references unknown skill '${node.skill}'`);
    }
    for (const drop of node.drops) {
      if (!Items.has(drop.itemId)) {
        log.warn("Registry", `node '${node.id}' drops unknown item '${drop.itemId}'`);
      }
    }
  }

  for (const npc of Npcs.list()) {
    const tree = Dialogues.get(npc.id);
    if (!tree) {
      log.warn("Registry", `npc '${npc.id}' has no dialogue tree`);
      continue;
    }
    if (!tree.nodes[npc.startNode]) {
      log.warn(
        "Registry",
        `npc '${npc.id}' startNode '${npc.startNode}' missing from its tree`,
      );
    }
    for (const [nodeId, node] of Object.entries(tree.nodes)) {
      for (const choice of node.choices) {
        if (choice.goto === "$end") continue;
        if (choice.goto.startsWith("action:")) continue;
        if (!tree.nodes[choice.goto]) {
          log.warn(
            "Registry",
            `dialogue ${npc.id}:${nodeId} choice goto '${choice.goto}' not found`,
          );
        }
      }
    }
  }
}

/** Returns the zone containing the given horizontal distance from origin. */
export function zoneForDistance(distance: number): ZoneDef | null {
  for (const z of Zones.list()) {
    if (distance >= z.minRadius && distance < z.maxRadius) return z;
  }
  return null;
}

/** Convenience for callers that already have a location. */
export function zoneForLocation(loc: { x: number; z: number }): ZoneDef | null {
  return zoneForDistance(Math.hypot(loc.x, loc.z));
}

export type { ItemDef, MobDef, SkillDef, ZoneDef };
