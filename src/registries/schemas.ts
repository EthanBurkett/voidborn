/**
 * Zod schemas for the JSON-defined registries. Parsing happens once at boot;
 * a malformed entry should throw with the field path so it's trivial to fix.
 */

import { z } from "zod";

// -------------------- Skills --------------------

export const SkillSchema = z.object({
  id: z.string(),
  displayName: z.string(), // MiniMessage
  icon: z.string(), // Bukkit Material name
  category: z.enum(["combat", "gathering", "crafting"]),
  description: z.string(),
});
export type SkillDef = z.infer<typeof SkillSchema>;

// -------------------- Items --------------------

const ItemBase = z.object({
  id: z.string(),
  display: z.string(),
  lore: z.array(z.string()).optional(),
  material: z.string(),
  stackSize: z.number().int().min(1).max(64).default(64),
  tier: z.number().int().min(0).max(5).default(0),
  value: z.number().int().min(0).default(0),
});

export const WeaponItemSchema = ItemBase.extend({
  category: z.literal("weapon"),
  damage: z.number(),
  skill: z.enum(["melee", "marksman", "tech"]),
  minLevel: z.number().int().min(1).default(1),
});

export const ArmorItemSchema = ItemBase.extend({
  category: z.literal("armor"),
  slot: z.enum(["helmet", "chestplate", "leggings", "boots"]),
  defense: z.number().int(),
  minLevel: z.number().int().min(1).default(1),
});

export const ConsumableItemSchema = ItemBase.extend({
  category: z.literal("consumable"),
  healAmount: z.number().optional(),
  potionEffect: z
    .object({
      type: z.string(),
      durationTicks: z.number().int().min(1),
      amplifier: z.number().int().min(0).default(0),
    })
    .optional(),
});

export const MaterialItemSchema = ItemBase.extend({
  category: z.literal("material"),
});

export const KeyItemSchema = ItemBase.extend({
  category: z.literal("key"),
});

export const ItemSchema = z.discriminatedUnion("category", [
  WeaponItemSchema,
  ArmorItemSchema,
  ConsumableItemSchema,
  MaterialItemSchema,
  KeyItemSchema,
]);
export type ItemDef = z.infer<typeof ItemSchema>;
export type WeaponItem = z.infer<typeof WeaponItemSchema>;
export type ArmorItem = z.infer<typeof ArmorItemSchema>;
export type ConsumableItem = z.infer<typeof ConsumableItemSchema>;

// -------------------- Mobs --------------------

export const MobSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  baseType: z.string(), // Bukkit EntityType
  tier: z.number().int().min(1).max(5),
  level: z.number().int().min(1),
  maxHealth: z.number().positive(),
  baseDefense: z.number().int().min(0),
  baseAttack: z.number().int().min(0),
  /** Bukkit SPEED potion-effect amplifier added on spawn (0 = none). */
  speed: z.number().int().min(0).default(0),
  glowing: z.boolean().default(false),
  creditDrop: z.object({ min: z.number().int().min(0), max: z.number().int().min(0) }),
  /** Per-skill XP awarded to the killer. Only the relevant key is consulted. */
  xpAward: z.record(z.string(), z.number().nonnegative()),
  drops: z
    .array(
      z.object({
        itemId: z.string(),
        chance: z.number().min(0).max(1),
        min: z.number().int().min(1).default(1),
        max: z.number().int().min(1).default(1),
      })
    )
    .default([]),
  /** Zone ids this mob is allowed to spawn in. */
  zones: z.array(z.string()).default([]),
});
export type MobDef = z.infer<typeof MobSchema>;

// -------------------- Zones --------------------

export const OverlayRuleSchema = z.object({
  /** Source materials this rule replaces (any match). */
  from: z.array(z.string()),
  /** Material to place. */
  to: z.string(),
  /** Noise threshold lower bound. Optional. */
  noiseMin: z.number().optional(),
  /** Noise threshold upper bound. Optional. */
  noiseMax: z.number().optional(),
});
export type OverlayRule = z.infer<typeof OverlayRuleSchema>;

// -------------------- Gathering nodes --------------------

/**
 * A mineable / harvestable "node" in the world. Wynncraft-style:
 *
 *   1. Visual: an ItemDisplay entity floating just above the surface,
 *      showing `displayMaterial` as a 3D model; faint TextDisplay nameplate
 *      above; optional `groundMaterial` deposit block at the surface.
 *   2. Right-click the ItemDisplay → MiningManager.startMining.
 *   3. Per-player bossbar fills over `miningTimeMs`. Particle/sound ticks
 *      every 0.5s for feedback.
 *   4. On completion → roll drops, award XP, despawn visuals, schedule
 *      respawn after `respawnSeconds`.
 *   5. On interrupt (player walks too far / disconnects) → cancel cleanly,
 *      free the node for the next miner.
 */
export const NodeDropSchema = z.object({
  itemId: z.string(),
  amount: z.number().int().min(1).default(1),
  chance: z.number().min(0).max(1).default(1),
});
export type NodeDrop = z.infer<typeof NodeDropSchema>;

export const NodePositionSchema = z.object({
  x: z.number(),
  z: z.number(),
});
export type NodePosition = z.infer<typeof NodePositionSchema>;

export const NodeSchema = z.object({
  id: z.string(),
  displayName: z.string(), // shown above the node
  /** Bukkit Material used as the 3D model in the ItemDisplay. */
  displayMaterial: z.string(),
  /** Optional Bukkit Material placed as a "deposit" block at the surface. */
  groundMaterial: z.string().optional(),
  /** Skill that gets XP on successful mining. */
  skill: z.string(),
  tier: z.number().int().min(1).max(5),
  xp: z.number().int().min(0),
  miningTimeMs: z.number().int().min(500).default(3000),
  respawnSeconds: z.number().int().min(5).default(30),
  drops: z.array(NodeDropSchema).min(1),
  /** Hand-placed (x,z) positions; surface Y is resolved at spawn time. */
  positions: z.array(NodePositionSchema).default([]),
});
export type NodeDef = z.infer<typeof NodeSchema>;

// -------------------- Shops --------------------

export const ShopOfferSchema = z.object({
  itemId: z.string(),
  /** Price in credits. Charged against on-person `credits`. */
  price: z.number().int().min(0),
  /**
   * Optional minimum level in the named skill before the offer unlocks.
   * Locked offers render as a barrier icon with the requirement in lore.
   */
  minLevel: z
    .object({ skill: z.string(), level: z.number().int().min(1) })
    .optional(),
});
export type ShopOffer = z.infer<typeof ShopOfferSchema>;

export const ShopSchema = z.object({
  id: z.string(),
  title: z.string(), // MiniMessage rendered as chest title
  /** Items the NPC is selling — player buys these. */
  forSale: z.array(ShopOfferSchema).default([]),
  /** Items the NPC will buy from the player. Reserved for Phase 6c. */
  buybacks: z.array(ShopOfferSchema).default([]),
});
export type ShopDef = z.infer<typeof ShopSchema>;

// -------------------- Quests --------------------

export const QuestStepSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string(),
    kind: z.literal("mobKill"),
    mobId: z.string(),
    count: z.number().int().min(1),
    description: z.string().optional(),
  }),
  z.object({
    id: z.string(),
    kind: z.literal("talkTo"),
    npcId: z.string(),
    description: z.string().optional(),
  }),
  z.object({
    id: z.string(),
    kind: z.literal("collectItem"),
    itemId: z.string(),
    count: z.number().int().min(1),
    description: z.string().optional(),
  }),
]);
export type QuestStep = z.infer<typeof QuestStepSchema>;

export const QuestRewardSchema = z.object({
  credits: z.number().int().min(0).default(0),
  xp: z
    .array(
      z.object({
        skill: z.string(),
        amount: z.number().int().min(0),
      }),
    )
    .default([]),
  items: z
    .array(
      z.object({
        itemId: z.string(),
        amount: z.number().int().min(1),
      }),
    )
    .default([]),
});
export type QuestReward = z.infer<typeof QuestRewardSchema>;

export const QuestSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  /** NPC id that hands this quest out. */
  giver: z.string(),
  minLevel: z.number().int().min(1).default(1),
  steps: z.array(QuestStepSchema).min(1),
  rewards: QuestRewardSchema,
});
export type QuestDef = z.infer<typeof QuestSchema>;

// -------------------- NPCs + Dialogue --------------------

export const NpcSchema = z.object({
  id: z.string(),
  displayName: z.string(), // MiniMessage shown above the NPC
  /** Bukkit EntityType used to render the NPC. VILLAGER is the default;
   *  ZOMBIE_VILLAGER for derelict drone-like operators. */
  baseType: z.string().default("VILLAGER"),
  location: z.object({
    x: z.number(),
    y: z.number(),
    z: z.number(),
    yaw: z.number().optional(),
    pitch: z.number().optional(),
  }),
  /** Starting dialogue node id. Maps into the dialogue tree for this NPC. */
  startNode: z.string(),
  /** Make the NPC subtly glow so players spot them at a distance. */
  glowing: z.boolean().default(true),
  /** Optional one-line "title" rendered under the display name. */
  subtitle: z.string().optional(),
});
export type NpcDef = z.infer<typeof NpcSchema>;

/**
 * A single line of dialogue. Lore on the speaker icon will render each entry
 * as one wrapped line, so keep individual entries short (~40 chars).
 */
const DialogueLineSchema = z.string();

/**
 * A choice the player can click. `goto` points to another node id, the
 * sentinel `$end` (close menu), or to an action like `action:<key>`.
 *
 * Action handlers are registered at boot in DialogueEngine.
 */
export const DialogueChoiceSchema = z.object({
  label: z.string(), // MiniMessage rendered as the slot item's name
  /** Either a node id in the same tree, or "$end", or "action:<key>[:<arg>]". */
  goto: z.string(),
  /**
   * Optional gate — only show this choice when the named flag is set on the
   * player session. Placeholder for quest gating in Phase 7.
   */
  ifFlag: z.string().optional(),
});
export type DialogueChoice = z.infer<typeof DialogueChoiceSchema>;

export const DialogueNodeSchema = z.object({
  text: z.array(DialogueLineSchema), // multi-line text
  choices: z.array(DialogueChoiceSchema).default([]),
});
export type DialogueNode = z.infer<typeof DialogueNodeSchema>;

export const DialogueTreeSchema = z.object({
  npcId: z.string(),
  nodes: z.record(z.string(), DialogueNodeSchema),
});
export type DialogueTree = z.infer<typeof DialogueTreeSchema>;

export const ZoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  displayName: z.string(),
  tier: z.number().int().min(0).max(5),
  color: z.string(), // MiniMessage color tag
  /** Inclusive lower bound on horizontal distance from origin. */
  minRadius: z.number().min(0),
  /** Exclusive upper bound. */
  maxRadius: z.number().min(0),
  mobIds: z.array(z.string()).default([]),
  maxMobsPerZone: z.number().int().min(0).default(0),
  pvpAllowed: z.boolean().default(true),
  description: z.string(),
  /**
   * Biome overlay substitutions, applied in order. First match wins per block.
   * Empty array (default) = no overlay; preserves vanilla terrain.
   */
  overlayRules: z.array(OverlayRuleSchema).default([]),
});
export type ZoneDef = z.infer<typeof ZoneSchema>;
