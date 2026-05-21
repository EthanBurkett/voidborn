# Voidborn — Design

> A sci-fi salvage MMO running entirely in TypeScript over the TypeCraft bridge.
> Paper handles rendering and physics; everything else — game state, persistence,
> AI, combat math, world overlay, NPCs, quests, economy — lives in this Bun process.

---

## 1. Vision

**Voidborn** drops every player on a derelict station outpost on a hostile,
mutated world. Stripped of memory and resources, you scavenge corrupted drones,
crack open derelict terminals, fabricate makeshift weapons, and push outward
through tiered zones of increasing danger toward the **Voidedge** — a
reality-fractured region where the cause of the catastrophe waits.

Mechanically it's RuneScape: many independent skills, all leveled by *doing*,
no classes, no respec, sandbox progression. Aesthetically it's *Annihilation*
crossed with *Subnautica*: alien but technological, decaying, lonely, weirdly
beautiful.

## 2. Locked-in decisions

| | |
|---|---|
| Theme | **Voidborn** — sci-fi salvage, dark exploration |
| Stack | Bun (TypeScript) + TypeCraft (typedcraft library) + Paper 1.21 + MongoDB |
| Phase 2 events | **Build first**, in the typedcraft library, before MMO work begins |
| World approach | **Procedural overlay** — vanilla terrain re-skinned per zone with noise-driven block stamping |
| Progression | **RuneScape-style** — many independent skills, leveled 1-99 each |

These are not up for debate without re-planning. Everything else below is
provisional and can shift.

## 3. Secondary decisions (locked 2026-05-12)

| | |
|---|---|
| PvP | **Opt-in toggle** via `/pvp on`/`off`. Both attacker and defender must be flagged. 30s cooldown before disabling so you can't dodge mid-fight. |
| Death penalty | **-10% of carried credits**, no item loss, no XP loss. The vault/bank shields the rest. |
| MVP scope | **Through Phase 4 + Phase 9a**. Combat, mobs, skills, XP, HUD, death/respawn. Phases 5–8 ship after MVP. |
| Concurrent players | **~64 target**. Soft-fail 96, hard-fail 128. Drives tick batching and per-zone mob caps. |
| Trading | **Deferred** past MVP. Easier to add than to revoke. |
| Hosting | **Single instance** (single Paper + single Bun). MongoDB indexed by player UUID so future shard-by-prefix stays viable. |

### Implications of "opt-in PvP"

- `PlayerSession` carries `pvpEnabled: boolean` (default false) + `pvpToggleAvailableAt: number` timestamp.
- `/pvp on` flips immediately, broadcasts a tier-colored "[FLAGGED]" tag.
- `/pvp off` checks 30s cooldown since the last successful hit dealt or taken; otherwise refuses with a chat error.
- `CombatManager`: a player-vs-player damage event resolves to `cancel` unless **both** sides are flagged.
- Chat: flagged players get a red `[F]` prefix in front of their name.

### Implications of "64 concurrent"

- Mongo writes go through a single bulk-write per flush tick (10s cadence).
- Per-zone mob cap of ~10; with 6 zones that's a global ceiling of 60 mobs at any time.
- The despawn sweep is capped at processing 50 mobs per pass.
- Action-bar HUD render parallelizes via `Promise.all` (each `sendActionBar` is one bridge cmd; 64 fits in budget).

## 4. World

### 4.1 Zone layout

Concentric rings centered on the spawn hub (0, 0). All distances are
horizontal (`hypot(x, z)`). The spawn point itself is at a fixed elevated
platform on top of vanilla terrain.

| Ring | Name | Distance from spawn | Tier | Theme |
|---|---|---|---|---|
| 0 | **Spawn Station** | 0–60 | safe | hand-built hub plaza (Phase 5b) |
| 1 | **Rusted Plains** | 60–300 | T1 (lv 1–10) | sand + iron, light orange palette |
| 2 | **Glasswastes** | 300–700 | T2 (lv 10–25) | shattered white concrete + glass |
| 3 | **Reactor Coast** | 700–1200 | T3 (lv 25–50) | leaking magenta/lime concrete, water |
| 4 | **Bonefield** | 1200–1800 | T4 (lv 50–75) | bone blocks + soul sand + soul fire |
| 5 | **Voidedge** | 1800+ | T5 (lv 75–99) | black concrete + portal blocks + sculk |

Zone determination is **purely distance-based**, not biome-based — that way
players can't escape a tier just by walking around a mountain. The zone they
are in determines (a) which mobs spawn around them, (b) which block overlay
applies to chunks near them, (c) which music/sound ambience plays.

### 4.2 Biome overlay (procedural)

On player movement we detect newly-entered chunks. If unmarked, we **overlay**
the chunk: read the world's surface column at each (x, z), and replace certain
blocks per zone using a 2-octave simplex noise seeded by `WORLD_SEED`.

Each zone has an `overlayRules: BlockSubstitution[]` table. Example for
**Glasswastes**:

| Source block | → | Noise > 0.4 | Noise > 0.1 | Otherwise |
|---|---|---|---|---|
| Grass | | white_concrete | smooth_quartz | glass |
| Dirt | | white_concrete_powder | bone_block | white_terracotta |
| Stone | | calcite | smooth_quartz | white_terracotta |
| Sand | | (leave) | (leave) | (leave) |

Trees/leaves/water are *never* overlaid to preserve readability of natural
features. Cave systems below y=40 are left untouched.

**Performance bound**: overlay is incremental and lazy.
- We don't pre-paint zones — we only re-skin the 16×16 chunk a player just entered.
- Marked chunks are remembered in `data/chunks-skinned.json` so we never re-skin.
- A chunk overlay is ~256 surface-column reads and ~30–150 setBlocks, batched
  via `bridge.world.fill` where possible. Budget: ~50 ms per new chunk.
- A new player exploring at a sprint enters ~4 chunks/second peak → ~200 ms/sec
  of overlay work. Acceptable.

### 4.3 Spawn hub (Phase 5b)

A hand-built ~50×50 plaza around (0, y, 0):
- Center: respawn obelisk (beacon block with custom lore).
- Four compass spokes leading into each tier ring.
- Storefronts: **Synthesizer Vendor**, **Salvage Broker**, **Repair Bay**, **Quest Board**.
- NPCs scripted to stand at each storefront.
- Surrounded by an invisible barrier of `BARRIER` blocks at y=64..70 to mark the
  no-PvP zone visually (and physically if PvP zones are gated this way).
- Built **once** on first server boot via `WorldStateRepo.spawnHubBuilt` flag.

## 5. Skills (the spine of progression)

Nine skills at MVP, expandable. Each levels 1–99 with the
[RuneScape XP curve](https://oldschool.runescape.wiki/w/Experience):
`xp(n) = floor((1/4) * Σ floor(L + 300 * 2^(L/7)))` for L in 1..n-1.

| Skill | Levels by... | Headline mechanic |
|---|---|---|
| **Melee** | hitting enemies in melee range | unlocks better weapons + +damage |
| **Marksman** | hitting with ranged weapons | bow/crossbow tiers, +range |
| **Tech** | casting "tech abilities" (right-click special items) | unlocks fabrication recipes |
| **Fortitude** | being damaged (and surviving) | +max HP (each level = +1 HP up to 99+20=119) |
| **Salvage** | breaking ore-like blocks (renamed) | unlocks deeper salvage nodes, better drops |
| **Scavenge** | breaking organic blocks (logs, leaves) | better organic-tier drops |
| **Hack** | interacting with terminals (placed by us) | reveals lore + grants credits |
| **Fabricate** | crafting at custom workbenches | unlocks weapon/armor recipes |
| **Synthesize** | "cooking" salvaged organic matter | heal items, buff items |

**Display**: `/skills` opens a 27-slot GUI showing all skills, current level,
progress bar to next level (as lore on each icon).

**Level-up FX**: title flash + firework particle + level-up jingle. If the new
level unlocks a recipe or zone, also chat-broadcast it.

## 6. Combat

### 6.1 Damage formula (per hit)

```
attackerEffective = base + (skillLevel * skillMultiplier) + weaponBonus + critRoll
defenderEffective = mobDefense + armorReduction
finalDamage = max(1, attackerEffective - defenderEffective) * randomJitter(0.85..1.15)
```

- Crit chance: 5% baseline, +1% per 10 levels in the relevant combat skill.
- Crit multiplier: 2x.
- Skill multipliers tuned per playtest (start 0.5 for Melee, 0.4 for Marksman).
- All numbers passed through `Math.max(1, ...)` so a hit always does *something*.

### 6.2 Custom weapons

Items live in `ItemRegistry` (see §11). A weapon entry:

```ts
{
  id: "salvaged_blade",
  display: "<gray>Salvaged Blade",
  lore: ["<dark_gray>+3 melee damage", "<dark_gray>Tier I"],
  material: "IRON_SWORD",
  damage: 3,
  skill: "melee",
  minLevel: 1,
  tier: 1,
  // Bukkit AttributeModifiers stamped onto the ItemStack at give-time.
  bukkitAttributes: { genericAttackDamage: 3 },
}
```

When given to a player, the weapon's static attributes go through the existing
`Player.give` op (which calls `ItemUtil.fromPayload`). The Bukkit-side damage
is the **floor** — our combat code *cancels* the default `EntityDamageByEntity`
on PvE hits and applies our calculated damage instead via `Entity.damage`.

### 6.3 Mob templates

Each mob template lives in `data/mobs.json`:

```ts
{
  id: "scrap_drone_t1",
  displayName: "<gray>Scrap Drone",
  baseType: "ZOMBIE",          // Mobs.ID — backing Bukkit entity type
  tier: 1,
  level: 3,
  maxHealth: 18,
  baseDefense: 1,
  baseAttack: 4,
  speed: 1.0,                  // potion-effect SPEED amplifier offset
  glowing: false,
  equipment: { mainHand: "rust_shard" },
  dropTable: "scrap_drone_drops",
  zones: ["rusted_plains"],
}
```

Spawned entities are tagged with `data.set({uuid, namespace:"voidborn", key:"mobId", value:"scrap_drone_t1"})`
via the Phase 4 PDC ops, so we can recover their template on respawn / reconnect.

### 6.4 Mob lifecycle

The spawner runs at 1 Hz per zone:

1. For each active zone (zones with ≥1 player within `zoneActiveRadius=120`):
2. Count alive `livingMobs[zone]`. If < `zone.maxAlive`, attempt one spawn.
3. Spawn around any nearby player at random angle, distance 30..60.
4. Apply potion effects + name + equipment + glowing per template.
5. Tag with PDC `mobId` for state recovery.

A separate despawn loop runs at 0.5 Hz:

1. For each tracked mob, find nearest player. If `dist > despawnRadius=80` for
   `despawnGraceSeconds=15`, kill via `Entity.remove`.
2. If mob entity returns null from `Entity.get` (already dead/despawned), drop
   from registry, award XP to last-attacker (tracked from EntityDamage events).

## 7. Items & inventory

### 7.1 Item registry

Static, in-memory, loaded from `data/items.json` at boot. Indexed by `id`.
Items have:
- `id` (string, stable)
- `display`, `lore` (MiniMessage)
- `material` (Bukkit Material — backing icon)
- `category` ("weapon" | "armor" | "consumable" | "material" | "key")
- `stackSize` (1..64, default 64)
- Category-specific fields (damage, defense, healAmount, recipe inputs, ...)
- `tier` for sort/filter
- `value` (credits, used for shop sell price)

### 7.2 Inventory model

We **use Bukkit's player inventory directly** for the on-person items. The
`ItemRegistry.toStack(id, amount)` serializes to `Minecraft.Item` so we can
`Player.give` it. We **don't** track inventory in MongoDB — we trust Bukkit
to be the source of truth for what's in the player's slots.

Why: keeping a parallel inventory model and reconciling it with Bukkit is a
rabbit hole. The cost is that inventories don't survive `/reload` cleanly, but
Paper persists them anyway.

We DO track:
- **Bank** (credits balance) — MongoDB.
- **Vault** (a separate stash, larger storage, accessed via NPC) — MongoDB.
- **Equipped sets** — MongoDB for restore on death.

### 7.3 Identifying items in the world

Items in inventory carry a Bukkit PDC `voidborn:itemId = "<id>"` so when a
player attacks with one, picks one up, or uses one at a workbench, we can
look up its registry entry without parsing MiniMessage from the name.

## 8. NPCs & dialogue

### 8.1 NPC entity model

NPCs are `VILLAGER` or `ARMOR_STAND` entities with:
- `setAI(false)`, `setInvulnerable(true)`, `setGlowing(true)` (visibility)
- Custom name + name visible
- PDC `voidborn:npcId = "<id>"`

Spawned once on world boot at fixed coordinates from `data/npcs.json`, then
restored from PDC if the chunk reloads. Their entity UUIDs are persisted to
`WorldStateRepo.npcs[npcId].entityUuid`.

### 8.2 Interaction (requires Phase 2 events)

`Player.Interact` (right-click on entity) is the primary interaction:
- Player right-clicks an NPC entity → bridge fires `Player.InteractEntity`
  with `{ entityUuid }`.
- We look up NPC by PDC, route to `DialogueEngine.start(playerId, npcId)`.
- DialogueEngine opens a chest GUI rendering current node text + choices as
  named items in fixed slots.
- Click handler advances the dialogue state, possibly fires side effects
  (give item, trigger quest, open shop).

### 8.3 Dialogue tree format

```ts
{
  npc: "salvage_broker_korr",
  start: "greet",
  nodes: {
    greet: {
      text: "<gray>You look exhausted. Pull anything good off the drones?",
      choices: [
        { label: "Sell what I've got.", goto: "sell" },
        { label: "What is this place?", goto: "lore_outpost" },
        { label: "Goodbye.", goto: "$end" },
      ],
    },
    sell: { action: "open_shop:salvage_broker", goto: "$end" },
    lore_outpost: {
      text: "<gray>What's left of one. Used to be...",
      choices: [{ label: "...", goto: "$end" }],
    },
  },
}
```

`$end` is a sentinel that closes the GUI. `action` keys are dispatched to
`DialogueEngine.actionHandlers`, registered at boot.

## 9. Quests

### 9.1 Format

```ts
{
  id: "intro_signal",
  title: "Faint Signal",
  giver: "tech_officer_vance",
  minLevel: 1,
  steps: [
    { id: "kill_3_drones", kind: "mobKill", mobId: "scrap_drone_t1", count: 3 },
    { id: "return", kind: "talkTo", npcId: "tech_officer_vance" },
  ],
  rewards: {
    credits: 50,
    xp: [{ skill: "melee", amount: 100 }],
    items: [{ id: "stim_pack", amount: 3 }],
  },
}
```

Step kinds supported at MVP: `mobKill`, `talkTo`, `collectItem`, `reachLocation`.

### 9.2 Tracking

`QuestTracker` subscribes to bridge events:
- `Entity.Damage` (with mob dying) → advances `mobKill` steps.
- `Player.InteractEntity` with NPC → advances `talkTo` steps.
- Periodic inventory poll (because we don't track inventory in DB) → advances
  `collectItem` steps.
- Player movement on tick → advances `reachLocation` steps.

State stored per player in `QuestStateRepo`:
```ts
{ playerId, questId, status: "active"|"complete"|"failed", stepProgress: {[stepId]: number}, startedAt }
```

## 10. Economy

### 10.1 Currency

**Credits** — single global currency, integer. Stored as `players[id].credits`.

### 10.2 Acquisition

- Mob drops (per-tier drop tables: T1 mob drops 1–5 credits + maybe an item).
- Shop sales (sell salvaged items).
- Quest rewards.
- Hack terminal rewards.

### 10.3 Shops

Defined in `data/shops.json`:

```ts
{
  id: "salvage_broker",
  npc: "salvage_broker_korr",
  buys: [{ itemId: "rust_shard", price: 2 }, { itemId: "drone_optic", price: 12 }],
  sells: [{ itemId: "stim_pack", price: 15 }, { itemId: "salvaged_blade", price: 100 }],
}
```

The shop GUI is a 54-slot double-chest split into "buy" (top) and "sell" (bottom).
Clicks route through `ShopOps.handleBuy / handleSell`. Currency is debited
atomically via `Wallet.transact(playerId, -amount)` which uses MongoDB
`findOneAndUpdate` with `$inc` and a `$gte` precondition to prevent races.

## 11. Death & respawn

> **Policy needs your input** — see Open Questions above.

Default assumption (overridable):
- Death restores HP, food.
- Player respawns at the Spawn Hub respawn obelisk.
- Player loses **10% of unbanked credits** (encourages bank visits).
- No item loss at MVP.
- All XP retained.

## 12. HUD

What the player sees moment-to-moment:

- **Bossbar** (Phase 3 of typedcraft, dependency): shows current zone + tier
  color. Always visible.
- **Action bar** (updated 2 Hz): shows credits + the skill they last gained XP in
  + that skill's current level + bar.
- **Title** (event-driven only): level-ups, zone entry, quest advance.
- **Chat tag**: per-player tier badge prefixed in chat broadcasts.

`/skills` opens skill menu. `/inv`, `/bank`, `/quests`, `/help` open their
respective menus.

## 13. Technical architecture

### 13.1 Stack

```
┌────────────────────────────────────────────┐
│  Paper 1.21 server (Java 21, JDK 25 build) │
│  └── TypeCraft plugin (Kotlin, RPC server) │
└──────────────────┬─────────────────────────┘
                   │ WebSocket :3001
                   ▼
┌────────────────────────────────────────────┐
│       Voidborn (this project, Bun)         │
│  ┌──────────────────────────────────────┐  │
│  │  typecraft Bridge (player/world/...) │  │
│  └──────────────────────────────────────┘  │
│  ┌──────────────────────────────────────┐  │
│  │  Game loop (5 Hz tick)               │  │
│  │  Registries (items, mobs, ...)       │  │
│  │  Managers (zone, combat, quest, ...) │  │
│  │  Sessions (per-player state)         │  │
│  └──────────────────────────────────────┘  │
└──────────────────┬─────────────────────────┘
                   │
                   ▼
┌────────────────────────────────────────────┐
│  MongoDB :27017/voidborn (persistence)     │
└────────────────────────────────────────────┘
```

### 13.2 Game loop / tick orchestrator

A single master tick at 5 Hz (200 ms). Slow subsystems run on coarser dividers:

| Subsystem | Cadence | What it does |
|---|---|---|
| HUD action bar refresh | 2 Hz (every 3 ticks) | per-player action bar render |
| Zone re-check | 1 Hz (every 5 ticks) | per-player zone detection + transition events |
| Mob spawner | 1 Hz | per-active-zone spawn budget check |
| Mob despawn sweep | 0.5 Hz | cull mobs no player has been near for 15s |
| Biome overlay sweep | 5 Hz | per-player check for newly entered chunk → overlay |
| Mongo flush | 0.1 Hz (every 50 ticks = 10s) | batched persistence of dirty sessions |

The orchestrator is **non-reentrant**: if a tick takes >150 ms, we log a warning
and skip the next one. Per-tick work is bounded by limits below.

### 13.3 Performance budget

Targets (single Bun process, ~16 concurrent players):

| Budget | Target |
|---|---|
| Bridge round-trip latency (cmd → res) | < 5 ms p50 / < 20 ms p99 |
| Master tick wall time | < 50 ms typical, < 150 ms worst |
| Mongo single op | < 10 ms |
| Chunk overlay | < 80 ms |
| Mob spawner per zone | < 5 ms |

Headroom comes from:
- **Batching**: `Promise.all` parallel sends; the bridge multiplexes responses by id.
- **Coarsening**: heavy work on slow dividers.
- **Spatial filter**: never iterate "all mobs" — index mobs by zone, only walk active zones.
- **Lazy state**: registries load once at boot, never re-read.

### 13.4 MongoDB schema

| Collection | Shape | Why |
|---|---|---|
| `players` | `{_id: uuid, name, credits, skills: {[id]: {level, xp}}, deathCount, createdAt, lastSeen, respawnLoc, vault: [{itemId, amount}]}` | per-player persistent state |
| `quests` | `{playerId, questId, status, stepProgress: {[stepId]: number}, startedAt}` | quest progress (composite key) |
| `worldState` | one doc `{spawnHubBuilt: bool, npcs: {[npcId]: {entityUuid, location}}, chunksSkinned: [{x,z}]}` | singletons |
| `events` | `{ts, kind, payload}` capped collection | append-only event log for replay/debug |

Indexes: `players._id` (default), `quests.{playerId, questId}` (unique compound).
Repos in `src/db/repos/` wrap each collection with typed methods.

### 13.5 Player session lifecycle

```
Player.Join event
   ↓
SessionManager.onJoin(uuid)
   ↓
load PlayerState from Mongo (or create blank doc)
   ↓
construct PlayerSession { uuid, state, kit, hud, lastZone, dirty }
   ↓
attach session to sessions Map<UUID, PlayerSession>
   ↓
fire Hub welcome (title + chat broadcast + restore HP/food)
   ↓
... (player plays) ...
   ↓
Player.Quit event
   ↓
SessionManager.onQuit(uuid)
   ↓
flush session to Mongo
   ↓
remove from sessions Map
```

Mid-session, the tick loop:
- marks sessions `dirty: true` on any state change
- on Mongo flush tick, persists dirty sessions in parallel, clears flag

### 13.6 Event subscriptions used

After Phase 2 of typedcraft lands:

| Event | Cancellable | Handler |
|---|---|---|
| `Player.Join` | no | SessionManager.onJoin |
| `Player.Quit` | no | SessionManager.onQuit |
| `Player.Chat` | yes (PROXY mode for our chat formatting) | ChatTagger.format |
| `Player.InteractEntity` | yes (cancel default villager UI) | NpcRouter.dispatch |
| `Player.Interact` (block / air) | yes | ToolUseRouter (right-click special items) |
| `Player.Move` | no | ZoneManager (coarse: zone-edge crossings only) |
| `Player.Death` | yes (we override drops/respawn) | DeathManager.handle |
| `Block.Break` | yes (skill XP + drop substitution) | SalvageManager / ScavengeManager |
| `Entity.Damage` | yes (we apply our custom damage instead) | CombatManager.handle |
| `Command.Execute` | no | Commands.dispatch |

All `cancellable: true` subscribers use deadlineMs=50 default; raise for slow handlers.

### 13.7 Authority model

The Bun process is the **single source of truth** for:
- Skill levels & XP
- Credits balance
- Quest state
- Mob HP (we track it; Bukkit's mob HP is a fallback display)

Bukkit is the source of truth for:
- Player position
- Inventory contents (we tag with PDC but trust slot state)
- Block placement (after our cancellation veto)

When the two disagree (e.g. an item appears that we didn't issue), we log it
to `events` collection and trust Bukkit. We do **not** roll back Bukkit state —
that fights the player.

## 14. Non-goals (explicit cuts)

- **No housing / building** — terrain is set dressing; players don't place
  blocks meaningfully. (Could add later as a "salvage your own outpost"
  endgame skill.)
- **No raids / instances** — all content is open-world tier-gated.
- **No guilds / parties** at MVP — every player progresses solo. Group play
  emerges from shared zones.
- **No mod-style data packs** — content lives in TS/JSON in this repo; no
  in-game admin tools to author quests.
- **No anti-cheat beyond authority model** — we trust the bridge. Players
  cracking the WebSocket secret can do anything; we don't try to defend
  against that.

## 15. Glossary (sci-fi reskin of RPG terms)

| RPG term | Voidborn term |
|---|---|
| Gold / coins | Credits |
| Goblin / kobold | Scrap Drone |
| Orc / brute | Heavy Drone |
| Dragon / boss | Sentinel / Behemoth |
| Magic / mage | Tech / Operative |
| Mining | Salvage |
| Woodcutting | Scavenge |
| Fishing | Hack (extract from terminals) |
| Smithing | Fabricate |
| Cooking | Synthesize |
| Tavern | Repair Bay |
| Blacksmith | Fabricator |
| Wizard | Operative |
| Spell | Routine |
| Mana | Heat |
| HP | Hull integrity |
| Death | Decoherence |
| Respawn | Reinstantiation |
| Quest log | Mission log |
| NPC | Operator (NPCs that talk) / Sentinel (NPCs that fight) |
