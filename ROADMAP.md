# Voidborn — Roadmap

Execution plan. Each phase is independently shippable in the sense that the
game is in a *coherent* state after each one. Earlier phases are
prerequisites for later ones — don't reorder.

The phases are sized assuming **1 dedicated focused day per "block"** (a
"block" is a coherent half-phase). This isn't a deadline, it's a calibration
hint for me: if a block is taking 3x its block-budget, I should pause and
re-scope rather than push through.

Decisions and surprises encountered during execution belong in PROGRESS.md,
not here. This file describes intent.

---

## Phase 0 — typedcraft Phase 2 events (PREREQUISITE)

**Why first**: the locked-in decision is that Voidborn won't ship without
proper events. Mob-kill XP, block-break XP, NPC right-click, custom damage
all need cancellable events.

Lives **upstream** in `typedcraft/` — not in this repo.

| Block | Work |
|---|---|
| 0a | EventBus's `emitAsk` is wired; add a smoke listener for `Block.Break` |
| 0b | `BlockEventsOps.kt` (BlockBreak, BlockPlace) + TS subscriptions |
| 0c | `PlayerEventsOps.kt` (Interact, InteractEntity, Move, Death, Respawn, Quit) |
| 0d | `EntityEventsOps.kt` (EntityDamage, ProjectileHit) |
| 0e | TS-side `Player.Death` / `Block.Break` / `Entity.Damage` integration test in `test/` |

**Done when**: `bridge.on("Block.Break", ..., { cancellable: true })` in
`typedcraft/typescript-proxy/test/index.ts` can cancel a mine. Same for
`Player.InteractEntity`.

---

## Phase 1 — Voidborn bootstrap

**Goal**: connects, joins, persists a player session round-trip.

| Block | Work | Files touched |
|---|---|---|
| 1a | Mongo client + connection check at boot | `src/db/client.ts` |
| 1b | `PlayerRepo`, `WorldStateRepo` with typed methods | `src/db/repos/*` |
| 1c | `PlayerSession` shape; `SessionManager` join/quit hooks | `src/players/*` |
| 1d | Tick orchestrator skeleton (5 Hz) with subsystem dividers | `src/tick.ts` |
| 1e | Mongo flush loop with dirty-flag batching | `src/players/persistence.ts` |
| 1f | `/voidborn` admin command — current zone, credits, skills (read-only debug) | `src/commands/*` |

**Done when**: I can `/voidborn` and see my session state; logging out and
back in persists `credits` and `lastSeen`.

---

## Phase 2 — Registries and zones

**Goal**: world is divided into tiered zones, the player knows where they are,
and we can index static data efficiently.

| Block | Work | Files touched |
|---|---|---|
| 2a | `ItemRegistry`, `MobRegistry`, `ZoneRegistry` loading from `data/*.json` | `src/registries/*`, `src/data/*` |
| 2b | Initial `data/zones.json` (5 zones per DESIGN §4.1) + skill registry | `src/data/zones.json`, `src/data/skills.json` |
| 2c | `ZoneManager` — per-player zone detection on tick | `src/world/ZoneManager.ts` |
| 2d | Title flash + chat broadcast on zone transition | `src/ui/ZoneBanner.ts` |
| 2e | Hub welcome message + spawn-bound on first join | `src/players/PlayerSession.ts` |

**Done when**: walking from spawn to (350, _, 0) fires a title "Entering
Glasswastes" with a tier-color subtitle.

---

## Phase 3 — Combat & mobs

**Goal**: mobs spawn in your zone, drop loot, give XP.

| Block | Work |
|---|---|
| 3a | `MobInstance` + `MobSpawner` per-zone budget; PDC tagging on spawn |
| 3b | Despawn loop with grace timer |
| 3c | `CombatManager`: subscribe to `Entity.Damage`, cancel default, apply our formula |
| 3d | Damage formula + crit roll; per-mob HP tracked authoritatively in TS |
| 3e | Mob death handler: drop credits, drop items per `DropTable` |
| 3f | Skill XP award on kill (Melee for melee, Marksman for ranged) |
| 3g | Initial seed: 4 T1 mob templates + 2 T2 templates |

**Done when**: walking into Rusted Plains spawns Scrap Drones, killing one
awards credits + Melee XP, and 16 nearby drones don't crash the tick loop.

---

## Phase 4 — Skills & XP curve

**Goal**: leveling feels good; HUD reflects progress.

| Block | Work |
|---|---|
| 4a | RuneScape XP table generation + memoization |
| 4b | `SkillSet` per-player state with `addXp(skill, n) → levelUpEvent?` |
| 4c | Level-up FX: title + firework particle + jingle |
| 4d | Bossbar HUD (needs Phase 3 of typedcraft library) — current zone, tier color |
| 4e | Action-bar HUD: credits + last-XP skill bar |
| 4f | `/skills` GUI: 27-slot chest showing all skills, level, progress lore |

**Done when**: killing a mob shows action-bar XP gain, hitting level 2 shows
title + sound, `/skills` displays all skills correctly.

---

## Phase 5 — World overlay & spawn hub

**Goal**: zones look distinct; spawn feels like a place.

| Block | Work |
|---|---|
| 5a | `BiomeOverlay`: simplex noise + per-zone substitution table; chunk-cache file |
| 5b | Per-zone overlay rules (Rusted Plains, Glasswastes, Reactor Coast, Bonefield, Voidedge) |
| 5c | Lazy overlay sweep on player chunk-cross |
| 5d | Hand-built spawn hub plaza (~50×50): respawn obelisk, 4 storefront buildings, compass spokes |
| 5e | Build-on-first-boot flag in `worldState.spawnHubBuilt` |

**Done when**: starting on a fresh world generates the hub at startup; sprinting
from spawn into Glasswastes leaves a trail of re-skinned chunks behind me.

---

## Phase 6 — NPCs, dialogue, shops

**Goal**: the world has people to talk to and things to buy.

| Block | Work |
|---|---|
| 6a | `NpcSpawner`: spawn villagers at boot from `data/npcs.json`, tag with PDC, persist UUIDs |
| 6b | NPC restoration on reload (check tagged entities, respawn missing ones) |
| 6c | `DialogueEngine` state machine + chest-GUI renderer |
| 6d | Action handlers: `give_item`, `open_shop`, `start_quest`, `complete_quest_step` |
| 6e | `Shop` GUI (54-slot split): buy / sell, transactional credit debit/credit |
| 6f | Initial NPCs: Salvage Broker, Synthesizer Vendor, Quest Officer, Repair Tech |

**Done when**: right-click on Salvage Broker opens a dialogue; "Sell what I've
got" opens his shop; selling 5 Rust Shards correctly credits 10 credits.

---

## Phase 7 — Quests

**Goal**: directed play. The intro quest "Faint Signal" walks new players
through combat, salvage, and a shop transaction.

| Block | Work |
|---|---|
| 7a | `QuestRegistry` loading from `data/quests/*.json` |
| 7b | `QuestStateRepo` for per-player progress |
| 7c | `QuestTracker` event subscriptions (mob kill, talk, item collect, location) |
| 7d | Step advance → action bar flash; quest complete → title + rewards |
| 7e | `/quests` GUI: active + complete log |
| 7f | Initial seed: 5 quests (1 intro per tier, all tier-gated) |

**Done when**: accepting "Faint Signal" tracks progress through 3 mob kills,
turning in completes the quest and pays rewards.

---

## Phase 8 — Gathering & crafting

**Goal**: alternative progression paths to combat.

| Block | Work |
|---|---|
| 8a | `SalvageManager` subscribes to `Block.Break`, gates by node tier + skill |
| 8b | `ScavengeManager` for organic blocks |
| 8c | Custom "node" block placement at zone boundaries (visible salvage nodes) |
| 8d | Hack terminals: armor stands with custom items, click to play minigame |
| 8e | `FabricationBench` GUI: 9-slot grid recipe matching, output → player |
| 8f | `SynthesizeBench`: similar but for organic→consumable |
| 8g | Initial recipe seed: 6 weapons + 4 armor pieces + 4 consumables |

**Done when**: I can break a salvage node, get rust shards + Salvage XP,
walk to a fabricator, craft a Salvaged Blade.

---

## Phase 9 — Polish & launch

**Goal**: it feels like a game, not a tech demo.

| Block | Work |
|---|---|
| 9a | Death & respawn flow (credits penalty, respawn obelisk teleport, FX) |
| 9b | Chat formatting (tier-colored player tags, system messages, `/help`) |
| 9c | Sound design pass (zone ambience, level-up jingle, kill chime, shop click) |
| 9d | Particle effects (zone-entry burst, level-up firework, fabrication spark) |
| 9e | First-time-user experience: auto-start intro quest on first join |
| 9f | Admin commands: `/voidborn give`, `/voidborn xp`, `/voidborn tp <zone>` |
| 9g | Performance audit + tick-time histogram logging |

**Done when**: a fresh player can join, get a welcome, accept the intro quest,
kill drones, sell loot, level up, and ding lvl 5 in Melee in ~15 minutes
without any features feeling broken.

---

## Decisions locked (2026-05-12)

All "open questions" from earlier drafts of this file have been answered. See
DESIGN.md §3 for the full table. TL;DR:

- PvP: opt-in via `/pvp on` (mutual flagging required)
- Death: -10% carried credits, no item loss
- MVP cut: end of Phase 4 + Phase 9a (death/respawn). 5–8 ship after MVP.
- Capacity: 64 concurrent, with batching
- Trading: deferred past MVP
- Hosting: single instance, DB schema shard-prefix-friendly

## MVP scope ribbon

```
Phase 0 — typedcraft events            [BLOCKER, upstream]
Phase 1 — bootstrap + sessions          [MVP]
Phase 2 — registries + zones            [MVP]
Phase 3 — combat + mobs                 [MVP]
Phase 4 — skills + XP + HUD             [MVP]
Phase 9a — death + respawn              [MVP]
─────────────── MVP LINE ───────────────
Phase 5 — world overlay + spawn hub     [post-MVP]
Phase 6 — NPCs + dialogue + shops       [post-MVP]
Phase 7 — quests                        [post-MVP]
Phase 8 — gathering + crafting          [post-MVP]
Phase 9b–g — polish, FX, FTUE, admin    [post-MVP]
```

**At MVP**, the game is: pick a tier, kill mobs in it, level skills, die,
respawn. No NPCs, no quests, no shops. Credits accumulate with nowhere to
spend them (the death penalty is the only sink until shops land). The
world is vanilla terrain — no overlay — so zones are invisible apart from
the HUD tier badge.

That's *enough* to be a coherent loop; the bones of an MMO.
