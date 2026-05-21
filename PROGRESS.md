# Voidborn — Progress log

Append-only record of what happened during execution. Entries should capture:
- What I built / changed
- What broke (and how I fixed it, or that it's still broken)
- Decisions I made that diverged from DESIGN.md or ROADMAP.md (with the reason)
- Open questions that came up mid-implementation

DESIGN.md and ROADMAP.md describe **intent**. This file describes **reality**.

---

## 2026-05-12 — Project scaffold (Phase 0 pre-prep)

Created the project tree at `c:\Users\Ethan\Documents\Projects\voidborn`:

- `package.json` — Bun-style; depends on `typecraft` via local file path
  (`file:../typedcraft/typescript-proxy`), plus `mongodb`, `simplex-noise`,
  `zod`.
- `tsconfig.json` — mirrors typedcraft's settings (strict, noUncheckedIndexedAccess,
  verbatimModuleSyntax, bundler resolution).
- `.env.example` — bridge URL/secret, mongo URL, tick interval, world seed.
- `.gitignore` — excludes node_modules, .env, runtime data.
- `src/index.ts` — smoke boot stub (connects to bridge, awaits Phase 1).
- `DESIGN.md` — design source of truth (this is the doc that gets cited).
- `ROADMAP.md` — execution plan, phases 0–9.
- `PROGRESS.md` — this file.

Directory tree:
```
src/
├── index.ts
├── db/
├── registries/
├── world/
├── entities/
├── combat/
├── players/
├── skills/
├── items/
├── quests/
├── npcs/
├── economy/
├── ui/
├── commands/
├── lib/
└── data/
    └── quests/
```

### Decisions locked in (from initial design Q&A)

- Theme: **Voidborn** sci-fi salvage.
- Phase 2 events: **build in typedcraft first** (before MMO Phase 1).
- World: **procedural overlay** (noise-stamped biomes per zone).
- Progression: **RuneScape-style** many-skill grind, 1-99 each.

### Known prerequisites

- `typedcraft/typescript-proxy/package.json` currently has `"module": "index.ts"`
  pointing at a non-existent file (the real entry is `src/index.ts`). Must fix
  before `bun install` will resolve the local file-dep cleanly. Tracked in the
  parent agent's todo list, not Voidborn's.

### Secondary decisions (answered same day)

- **PvP**: opt-in via `/pvp on`. Mutual flagging required to deal PvP damage.
  30s cooldown before un-flagging so players can't dodge mid-fight. Adds a
  `[F]` chat prefix for flagged players.
- **Death**: -10% of carried credits, no items lost, no XP lost.
- **MVP**: Phases 0–4 plus 9a (death/respawn). 5–8 ship later.
- **Capacity**: 64 concurrent target. Mongo bulk-write batching. Per-zone
  mob cap ~10 → 60 mobs in the world max.
- **Trading**: deferred past MVP.
- **Hosting**: single Paper + single Bun. DB indexed by player UUID so a
  future shard-by-prefix is possible if we ever need it.

All previously-open questions from ROADMAP.md are now locked. Next session
can start Phase 0 implementation (typedcraft Phase 2 events).

---

## 2026-05-12 — Phase 0 (typedcraft events) done

Implemented all of Phase 0 in the upstream typedcraft repo. Files touched:

**Kotlin (new):**
- `kotlin-plugin/.../ops/BlockEventsOps.kt` — `Block.Break`, `Block.Place`
- `kotlin-plugin/.../ops/PlayerEventsOps.kt` — `Player.Interact`, `Player.InteractEntity`, `Player.Move`, `Player.Death`, `Player.Respawn`, `Player.Quit`
- `kotlin-plugin/.../ops/EntityEventsOps.kt` — `Entity.Damage`, `Entity.Death`, `Entity.ProjectileHit`

**Kotlin (updated):**
- `TypeCraft.kt` — register the three new modules.

**TypeScript (updated):**
- `src/types/index.ts` — added 11 new event kinds to `Websocket.Events.Schemas`, `PayloadMap`, and `Events.*` enums. New shapes: `PlayerRef`, `EntityRef`.
- `src/index.ts` — `Bridge.dispatchEvent` now hydrates all known ref fields (`player`, `entity`, `attacker`, `attackerShooter`, `killer`, `hitEntity`, `projectile`, `shooter`) uniformly via the factory registry.
- `test/arena/ArenaManager.ts` — uses `Entity.Death` event for instant kill credit; the 1 Hz `Entity.get` poll stays as a safety net for chunk-unload edge cases.
- `test/index.ts` — `/tc_protect` toggles cancellable Block.Break demo; `/tc_events` logs the next occurrence of every Phase 2 event kind once.

**Design decisions during implementation:**
1. **Player.Move filtered to chunk crossings.** Raw PlayerMoveEvent fires every tick, ~20 Hz per moving player. Bridge would flood. Chunk-cross is what zone-overlay needs anyway.
2. **PlayerDeathEvent isn't natively cancellable in Bukkit**, so a `cancel:true` reply is interpreted as "soft-cancel" — sets `keepInventory=true`, `keepLevel=true`, `droppedExp=0`, clears drops. Hard-cancel must happen earlier on EntityDamage. Documented inline.
3. **Same for EntityDeathEvent** — can't un-die a mob from this event. Soft-cancel suppresses drops and XP.
4. **Hydration is now generic.** `Bridge.dispatchEvent` walks a known list of ref-field names (`PLAYER_REFS`, `ENTITY_REFS`) and hydrates whichever exist. Adding a new event with an entity ref means just naming the field one of those, no dispatch code changes.
5. **`Player.Interact` and `Player.InteractEntity` separated.** Bukkit splits them too. The latter is what Voidborn's NPC routing will use.

**Known caveats (carry-over from earlier):**
- `Sound.valueOf`, `Particle.valueOf`, `PotionEffectType.getByName` are deprecated; cross-version `SoundUtil.resolveKey` + `Registry.ATTRIBUTE` lookup are already in place.
- Cancellable events on the main thread block for up to deadlineMs (default 30). For high-frequency events use carefully.

Next session: Voidborn Phase 1 — Mongo client, repos, sessions, tick orchestrator.

---

## 2026-05-12 — Voidborn Phase 1 done (bootstrap + sessions)

Wired the bun process end-to-end so a player who joins gets a persistent Mongo
doc, and quitting flushes state cleanly.

**New files:**
- `src/lib/log.ts` — timestamped logger (info/warn/error/debug).
- `src/config.ts` — env-validated config loader + cadence constants.
- `src/db/client.ts` — lazy Mongo connect with 5s timeouts (fail-fast at boot).
- `src/db/repos/PlayerRepo.ts` — load-or-create, bulk flush, atomic credit
  transactions via `findOneAndUpdate` with `$gte` precondition.
- `src/db/repos/WorldStateRepo.ts` — singleton doc for hub state, NPC UUIDs,
  skinned chunks.
- `src/players/PlayerState.ts` — `PlayerStateDoc` schema; `blankPlayerState`
  factory matching DESIGN §13.4.
- `src/players/PlayerSession.ts` — runtime wrapper, dirty-flag, PvP toggle
  with 30s cooldown enforcement.
- `src/players/SessionManager.ts` — installs Player.Join / Player.Quit
  handlers, owns the live sessions Map, drives bulk flush.
- `src/tick.ts` — non-reentrant master tick with subsystem dividers, warn at
  50ms, skip-next at 150ms.
- `src/commands/index.ts` — `/voidborn` (stats/flush/credits) and `/pvp`.
- `src/index.ts` — boot wiring per DESIGN §13.5.

**Design follow-through:**
- All four locked decisions are exercised: PvP cooldown (PlayerSession),
  64-concurrent batching (PlayerRepo.flushMany bulk-write), shard-friendly
  schema (player UUID as `_id`, no cross-player joins).
- Tick cadences match DESIGN §13.2: master 5 Hz, mongo flush every 10s.
- The `/voidborn stats` command surfaces the full schema (credits, kills,
  deaths, pvp, skills) as a sanity check for the persistence layer.

**Not yet wired (deferred to later phases):**
- No XP/level mechanics — Phase 4.
- No mobs spawning — Phase 3.
- No zones — Phase 2 (of Voidborn).
- HUD is action-bar only via `/voidborn`; no per-tick refresh — Phase 4.

**Verification path** (manual, requires Paper + Bun + Mongo running):
1. Start Paper with TypeCraft jar built from the post-Phase-0 sources.
2. Start mongod on localhost:27017.
3. `cd voidborn && bun install` (pulls mongodb, simplex-noise, zod, the
   local typecraft).
4. `bun run dev`. Expect: `[Mongo] connected, db=voidborn` then `[Boot]
   bridge ready` then `[Tick] started @ 200ms (5.0 Hz)`.
5. Join Paper server. Expect: `[Session] +<name> (credits=0, deaths=0)`.
6. `/voidborn stats` ingame. Expect: a multi-line MiniMessage stats card.
7. `/voidborn credits 100`. Expect: action bar shows new balance 100.
8. `/pvp` → flagged. `/pvp` again immediately → cooldown rejection.
9. Quit. Expect: `[Session] -<name>` and `[Tick] flushed 1 sessions`.
10. Re-join. Expect: credits=100 carried over.

**Known gotchas:**
- `voidborn` package depends on `typecraft` via `file:../typedcraft/typescript-proxy`.
  Run `bun install` once after every change in typedcraft's exports — Bun caches
  the local link.
- Mongo must already be running. Boot will throw within 5s if not. By design.
- We don't import Mob types yet; some node_modules type warnings are expected
  until Phase 2 lands the registries.

**Open question (re-raise later):**
- Should the credit-charge guard live in PlayerRepo (current) or in
  PlayerSession (so we can debit optimistically and rollback on Mongo
  failure)? Lean repo-side for atomicity; PlayerSession.addCredits should
  go through PlayerRepo.transactCredits in Phase 3 when shops land.

---

## 2026-05-12 — DB layer migrated to Mongoose

Swap-out per user request. Same functional surface, mongoose backing.

**Files touched:**
- `package.json` — `mongodb` → `mongoose ^8.8.0`.
- `src/db/client.ts` — now wraps `mongoose.connect` instead of `MongoClient`.
  Same connect-timeout, same fail-fast at boot, same ping for sanity check.
- `src/db/models.ts` (new) — `PlayerModel`, `WorldStateModel`. `_id` overridden
  to `String` so we can use UUIDs as keys. `versionKey: false` since we use
  full-doc replace on flush. `skills` and `npcs` typed as `Schema.Types.Mixed`
  (plain objects) instead of Mongoose `Map` — `.lean()` then returns ergonomic
  `Record<>` shapes that match our TS types.
- `src/db/repos/PlayerRepo.ts` — `findById/findOneAndUpdate/bulkWrite` via
  `PlayerModel`. All reads `.lean<PlayerStateDoc>()` so callers get plain JS
  matching the existing contract. `createIndexes` now calls `syncIndexes()`.
- `src/db/repos/WorldStateRepo.ts` — same treatment with `WorldStateModel`.
  `WorldStateDoc` type now lives here (no more dependency on the old
  `getDb()` helper).

**Why mongoose**:
- Schema-level validation gives us a louder boundary when a doc is shaped wrong.
- `syncIndexes` is one call vs. manually replaying every `createIndex`.
- Bulk-write API is identical to the native driver, so the flush path didn't
  need rewriting.

**Decision: still using `.lean()` everywhere** — we maintain `PlayerStateDoc`
as the TS source of truth and treat Mongoose hydration as overhead we don't
need. Sessions own their mutable in-memory copy; persistence is full-doc
replace. Mongoose's middleware/virtuals/getters are deliberately unused.

No public API change — `connectMongo(url)` / `closeMongo()` / `PlayerRepo` /
`WorldStateRepo` signatures all identical to the pre-migration code.

---

## 2026-05-12 — Voidborn Phase 2 done (registries + zones)

The static-data spine and zone detection. Players now get a title flash when
they cross a tier boundary; `/voidborn stats` shows their current zone.

**New files:**
- `src/data/skills.json` — 9 skills per DESIGN §5 (melee/marksman/tech/fortitude /salvage/scavenge/hack/fabricate/synthesize).
- `src/data/items.json` — 14-item seed: 4 weapons, 4 armor, 2 consumables, 3 materials, 1 cosmetic key.
- `src/data/mobs.json` — 6 mob templates (3× T1, 2× T2, 1× T3) with credit drops, item drops, XP awards per skill.
- `src/data/zones.json` — 6 zones (Spawn Station + 5 tier rings, distance 0–999999).
- `src/registries/schemas.ts` — zod schemas. `ItemSchema` is a discriminated union over `category` (weapon/armor/consumable/material/key) with type narrowing.
- `src/registries/index.ts` — `Skills`, `Items`, `Mobs`, `Zones` exported as immutable in-memory `Registry<T>`. `validateCrossReferences()` warns (doesn't throw) for dangling `mob.drops[].itemId`, `mob.zones`, `mob.xpAward` keys, `zone.mobIds`. `zoneForDistance` / `zoneForLocation` helpers.
- `src/lib/math.ts` — `distFromOrigin`, `horizontalDist`, `chunkCoord`.
- `src/world/ZoneManager.ts` — runs on the 1 Hz tick divider, reads each session's cached `lastLocation`, computes zone via `zoneForLocation`, fires `ZoneBanner.show` on transitions. Zero RPCs in the hot path.
- `src/ui/ZoneBanner.ts` — sends title + amethyst-chime sound on tier-up; quiet action-bar on first-detection-after-login; quiet "Returning to" title on tier-down.

**Updated:**
- `src/players/PlayerSession.ts` — added `lastLocation: Location | null` and `currentZoneId: string | null` (ZoneManager owns mutations of the latter).
- `src/players/SessionManager.ts` — seeds `lastLocation` from the hydrated Player on join; subscribes to `Player.Move` and `Player.Respawn` to keep it fresh. Zero round-trips per zone check.
- `src/commands/index.ts` — `/voidborn stats` now shows current zone with tier color; new `/voidborn registries` reports counts.
- `src/index.ts` — calls `validateCrossReferences()` at boot, registers `zone-check` subsystem on the tick orchestrator at the configured cadence.

**Design follow-through:**
- The hot path is pure math on cached state. With 64 sessions × 1 Hz that's 64 hypot() calls per second — negligible.
- Zone definitions are sorted by `minRadius` at load time so `zoneForDistance` can short-circuit (or be upgraded to binary search later if zone count explodes).
- Cross-reference warnings are loud-but-non-fatal so content authors can iterate without a full boot abort.
- ZoneBanner is intentionally restrained: title only on tier promotion, quiet action-bar otherwise. Avoids spamming on small back-and-forth wanders near a boundary.

**Verification additions** (re-running the smoke test from Phase 1):
- `[Boot] registries: 9 skills, 14 items, 6 mobs, 6 zones` should appear before bridge connect.
- Walk 60+ blocks from spawn in any direction → title "Entering Rusted Plains" with description subtitle.
- Walk further to 300+ → "Entering Glasswastes" with white tier color.
- Walk back → quiet "Returning to Rusted Plains".
- `/voidborn registries` ingame prints all four sizes.
- `/voidborn stats` includes the current zone line.

**Open follow-ups (queued for Phase 3):**
- Drop-table resolver is implicit in `mob.drops[]` — extract to `combat/DropTable.ts` once the combat manager needs it.
- Mob spawn budget per zone (`maxMobsPerZone`) is defined but not consumed yet — MobSpawner reads it in Phase 3.
- `pvpAllowed` on zones is defined but not enforced — wires up in Phase 3 alongside CombatManager.

---

## 2026-05-12 — typedcraft HUD bundle (Phase 3 upstream) + Voidborn Phase 3

User redirected: instead of finishing Voidborn Phase 3 with weak action-bar feedback, paused to land a proper HUD primitive bundle in typedcraft first, then resumed Voidborn Phase 3 with the new tools available.

### typedcraft additions (4 new ops modules)

**Kotlin:**
- `BossbarOps.kt` — Adventure-backed bossbars. `create`/`update`/`addViewer`/`removeViewer`/`broadcast`/`destroy`. Tracks viewer set per bar so destroy can hide from all viewers cleanly.
- `DisplayOps.kt` — Display entities (TEXT/ITEM/BLOCK) for floating UI in 3D space. Supports billboard mode (CENTER for "always face viewer"), scale, translation, view range, shadow, interpolation, ARGB background color, text alignment. Optional `lifespanTicks` auto-removes for ephemeral cases (damage numbers).
- `ScoreboardOps.kt` — per-player sidebar with up to 15 MiniMessage lines. Uses team-prefix rendering so duplicate-looking lines don't collide on the Bukkit-side entry uniqueness check.
- `TablistOps.kt` — `Tablist.set { header?, footer? }` per player.

**TypeScript:**
- `src/ops/{Bossbar,Display,Scoreboard,Tablist}Ops.ts` — typed wrappers around `bridge.sendCmd`.
- `src/classes/Bossbar.ts` — fluent API: `await Bossbar.create(bridge, {...}); await bar.setProgress(0.5);`.
- `src/classes/TextDisplay.ts` — fluent API + a static `floatingDamage(bridge, location, amount, crit)` helper that spawns + auto-fades a damage number.
- `src/types/index.ts` — full type surface for all four ops.

**Other:**
- `pom.xml` — bumped `paper-api` to `26.1.2.build.63-stable` (new naming scheme: `<mc-version>.build.<n>-<channel>`, post-2026 Paper retired `-R0.1-SNAPSHOT`).
- `paper-plugin.yml` — `api-version: '26.1'`.
- `TypeCraft.kt` — registers all four new modules in `onEnable`.
- `Bridge` constructor — instantiates `bossbar`/`display`/`scoreboard`/`tablist` ops groups.

### Voidborn Phase 3 (using the new primitives)

**New files:**
- `src/skills/xpTable.ts` — RuneScape XP curve (1..99). `xpForLevel`, `levelForXp`, `progressToNext` (memoized at module load).
- `src/skills/SkillSet.ts` — `addXp(state, skillId, amount)` returns a `LevelUpEvent` on level change. Pure, easily testable.
- `src/combat/damage.ts` — `rollDamage` with crit chance scaling, multiplicative jitter, defense subtraction; `rollMobDamage` for mob→player.
- `src/combat/DropTable.ts` — `rollDrops(mob, rng)` returns `{credits, items}`. Pure.
- `src/entities/MobInstance.ts` — runtime mob record: uuid, defId, def, zoneId, hp, spawnedAt, lastAttacker, lastLocation.
- `src/entities/MobTracker.ts` — UUID→MobInstance Map, per-zone count, Entity.Damage attacker-tracking, Entity.Death routing to registered handlers, cull sweep (despawn idle mobs after 15s with no player within 80 blocks).
- `src/entities/MobSpawner.ts` — per-zone budget check at 1 Hz. Picks a random in-zone player, spawns one mob from the zone's roster 15-35 blocks away, applies tier flair (glow, speed potion, max HP).
- `src/combat/CombatManager.ts` — subscribes to `Entity.Damage` cancellable. For player-on-tracked-mob hits: cancels Bukkit's formula, computes our own via `rollDamage`, syncs visual HP via `entity.setHealth`, kills via `entity.kill` if HP ≤ 0. Spawns a floating damage number via `TextDisplay.floatingDamage`. Registers a death handler on MobTracker that pays credits + XP + item drops + level-up title/sound.
- `src/ui/Hud.ts` — per-player bossbar (tier color, zone name) + scoreboard sidebar (credits / bank / kills / deaths / melee skill / PvP flag). Refreshed at HUD cadence; reaps bossbars for disconnected sessions; cleanly destroys on shutdown.

**Updated:**
- `src/db/repos/PlayerRepo.ts` + `WorldStateRepo.ts` — defensive read normalization. Mongoose `.lean()` doesn't apply schema defaults to older docs; we now merge the loaded shape over a blank template so callers always see the full structure. Fixed the boot crash on `Object.keys(worldState.npcs)`.
- `src/index.ts` — installs `MobTracker`, `MobSpawner`, `CombatManager`, `Hud`. Adds tick subsystems: `mob-spawn` (1 Hz), `mob-cull` (0.5 Hz), `hud-refresh` (HUD cadence). Heartbeat now logs mob count.

**End-of-Phase-3 game loop:**
- Walk into Rusted Plains → mobs spawn around you, glow if T2+.
- Swing at one → our custom damage applies, floating yellow/red number appears, mob HP bar reflects our authoritative value.
- Crit → bigger gold ✦7✦ number, scale 1.4.
- Kill → credits added, melee XP added, item drops dropped into inventory, level-up title + jingle on threshold cross.
- Scoreboard updates next HUD tick.
- Bossbar at top always shows current zone + tier.

**Known caveat:**
- Mob HP bar may briefly desync if multiple players hit a mob at the exact same tick — our handlers serialize per-event but the visual sync via `setHealth` races. Acceptable for v1.
- Weapon damage is currently always 0 — Phase 8 (gathering/crafting) wires `Items.get(itemId).damage` into the formula once we know which weapon the attacker is holding.

**Voidborn MVP scope check** (per ROADMAP.md): Phases 0-4 + 9a. Phase 3 ✓ done. Phase 4 (full skill levelup FX + /skills GUI) is partly done via the inline title in CombatManager — the formal `/skills` GUI menu is the remaining MVP work, plus Phase 9a death penalty.

---

## 2026-05-12 — Phase 4 close-out + UI overhaul + Phase 5 (biome overlay)

### Phase 4 close-out

- **`/skills` GUI** (`src/ui/SkillsMenu.ts`) — 27-slot chest, 9 skills by category (combat top, gathering middle, crafting bottom). Each icon stacks to its level (cap 64); lore shows 20-cell XP bar + xp-to-next + total xp. Gray glass filler. Aliased `/sk`.
- **`src/ui/LevelUpFx.ts`** — bigger title with ★ MILESTONE ★ at L10/25/50/75/99, louder sound, TOTEM_OF_UNDYING + FIREWORK particle bursts at the player's feet.
- CombatManager calls `playLevelUpFx` instead of an inline title.

### Player attributes system (NEW)

- **typedcraft op**: `Player.setAttribute` / `Player.getAttribute` — generic Bukkit-attribute mutator. NamespacedKey registry path so `max_health` / `generic.max_health` / `minecraft:max_health` all resolve.
- **`src/players/PlayerStats.ts`** — pure derived stats from skill levels. At L99: 119 HP, 10.8 attack, 2.99 atk-speed, 9 armor, 35% crit, 2.99x crit damage, 0.18 movement.
- **`src/players/StatsManager.ts`** — applies stats via `setAttribute` on join + after every level-up. Cached so we don't re-RPC unchanged values.
- **`damage.ts` rewritten** — `rollDamage` takes `PlayerStats`; armor reduction has soft cap (80%).

### Mob visual overhaul

- **Vanilla customName retired** for spawned mobs:
  - **`Nameplate.ts`** — TextDisplay above each mob: line 1 = name + Lv.N, line 2 = HP bar (green→yellow→red) + numeric. Billboard CENTER, semi-transparent backdrop, scale 0.7. Mounted via new `Entity.addPassenger` op so it tracks the mob.
  - Refreshes on every damage hit (CombatManager calls `updateNameplate`).
  - Cleaned up on death AND cull sweep.
- **`Entity.spawn` MiniMessage fix** — any caller still passing `name:` now parses MiniMessage instead of treating it as literal text.

### Combat fairness fixes

- **Vanilla drops/XP suppressed.** MobTracker subscribes to `Entity.Death` with `cancellable: true` and returns `{cancel:true}` for tracked mobs — Bukkit clears its drops list and droppedExp.
- **Sunburn off.** Every spawned mob gets `FIRE_RESISTANCE` with `Number.MAX_SAFE_INTEGER` duration. They're our mobs; daylight is irrelevant.

### Phase 5 — Biome overlay

- **typedcraft op `World.skinChunk`** — server-side bulk overlay: reads top surface column of one chunk, samples Bukkit's `SimplexOctaveGenerator` per (x,z), runs first-match-wins substitution rules, returns blocks-changed count. **One RPC per chunk** instead of 256 round-trips.
- **`zones.json` extended** with `overlayRules` per zone:
  - Rusted Plains → orange terracotta + granite + dead bushes
  - Glasswastes → white concrete + smooth quartz + calcite/diorite
  - Reactor Coast → magenta/lime concrete + warped nylium + prismarine
  - Bonefield → bone blocks + soul sand/soil + tuff
  - Voidedge → sculk + black concrete + obsidian + sculk shriekers in trees
- **`BiomeOverlay.ts`** — subscribes to `Player.Move` (chunk-cross). Per new chunk: looks up zone, calls `World.skinChunk`, marks chunk skinned, persists to `worldState.chunksSkinned`.
- **Seed** derived from `WORLD_SEED` env via FNV-1a hash → 53-bit safe int. Reproducible.
- Hydrated at boot via `BiomeOverlay.hydrateFromDb`.

### HUD diagnostics

- `Hud.refreshOne` now logs `[Hud] bossbar attached` on success and `[Hud] bossbar create FAILED` (ERROR level) on failure — surfaces stale typedcraft.jar problems instead of silently dropping the bossbar.

### Remaining MVP work

- Phase 9a — death penalty (-10% credits, respawn at hub). Spawn-hub plaza generation is Phase 5b (not MVP-blocking; pairs with Phase 6 NPCs).

---

## 2026-05-12 — Custom world gen + Phase 9a (MVP closer) + Phase 6 (NPCs)

### Custom world generation

Replaced flat-world preset with a real procedural ChunkGenerator.

**Kotlin (new package `world/`)**:
- `VoidbornChunkGenerator.kt` — `ChunkGenerator` subclass. Distance-from-origin drives terrain style; two layered `SimplexOctaveGenerator`s (large + detail). Per-tier zones produce distinct surface/sub-surface/feature blocks. Caves/structures/mobs/decorations all disabled — we own block placement.
- `VoidbornBiomeProvider.kt` — `BiomeProvider` subclass. Same distance brackets → vanilla biome lookup via `Registry.BIOME` (Paper 26 Keyed pattern). Drives ambient sound, fog, music per zone.

**TypeCraft.kt** — added `getDefaultWorldGenerator` + `getDefaultBiomeProvider` overrides keyed on world name "voidborn". This is the auto-discovery path for subsequent server boots; the explicit-create path in `WorldOps.create` is for the very first boot.

**WorldOps.kt** — `World.create` now accepts `generator: "voidborn"` and wires the ChunkGenerator + BiomeProvider on the `WorldCreator`.

**Voidborn `WorldGenerator.ts`** — drops the flat-world JSON preset entirely; passes `generator: "voidborn"`. Hub still builds on the y=64 flat plaza inside the spawn ring.

**Voidborn boot** — `BiomeOverlay` no longer installed (redundant). Kept on disk for future per-chunk decoration features.

### Phase 9a — Death penalty (MVP closer)

`combat/DeathManager.ts`:
- Subscribes to `Player.Death`.
- Computes 10% penalty on on-person `credits` (floor; banked credits safe).
- Increments `deathCount`.
- Marks session dirty (Mongo flush picks it up).
- Sends red "YOU DIED" title with subtitle "Lost N credits to <killer>".
- Broadcasts a chat-bar mortality message.
- Force-teleports to hub spawn coordinates (belt-and-suspenders alongside the `Player.Respawn` corrective tp in SessionManager).

Game rules `keepInventory:true` and `doImmediateRespawn:true` (set by WorldGenerator) make this feel snappy — no death screen, items stay, only credits suffer.

### Phase 6 — NPCs + dialogue

**Schema additions** (`registries/schemas.ts`):
- `NpcSchema` — id, displayName (MiniMessage), baseType, location, startNode, glowing, subtitle.
- `DialogueTreeSchema` — npcId + map of node id → `{ text: string[], choices: {label, goto, ifFlag?}[] }`.
- `goto` accepts node ids, `$end` sentinel, or `action:<key>[:arg:arg]` for handler dispatch.

**Seed data**:
- `data/npcs.json` — 4 hub NPCs at the corners of the plaza (Salvage Broker, Synth Vendor, Quest Officer, Repair Tech).
- `data/dialogues/*.json` — one tree per NPC with multiple nodes and at least one branching choice; placeholders for shop/quest actions (Phase 6b/7).

**Cross-reference validation** — `validateCrossReferences()` now also warns on: NPC without dialog, missing startNode, broken `goto` references.

**`npcs/NpcSpawner.ts`**:
- Spawns each NPC from registry at world ready. UUID persisted to `worldState.npcs` so subsequent boots skip respawn if the entity is still alive.
- On boot, queries each persisted UUID via `Entity.get`; if gone, respawns.
- Each NPC: villager (default) with `setNoAI=true`, `setInvulnerable=true`, optional glow. Floating TextDisplay nameplate (2-line — display + subtitle) mounted as passenger.
- Maintains a `npcId ↔ entityUuid` map exposed via `npcIdForEntity` for interaction routing.

**`npcs/DialogueEngine.ts`**:
- Per-player state machine. Tracks active node + menu instance.
- Subscribes to `Player.InteractEntity` (cancellable). Returns `cancel:true` if the entity is one of our NPCs (suppresses villager trade UI), then fires `start(playerUuid, npcId)` fire-and-forget.
- Subscribes to `Gui.Click` to resolve choice clicks (slots 18..23 are the bottom-row choice icons).
- Subscribes to `Gui.Close` to clean up tracking.
- Renders each node as a 27-slot chest: slot 4 = speaker icon with dialog text as lore, slots 18..N = choice icons (lime/yellow/light-blue/purple/orange/red dyes), gray-glass-pane filler everywhere else.
- Action handler registry: `registerAction(key, handler)` for `action:<key>` choices. Handlers receive `{bridge, playerUuid, args, defaultGoto}` and return `{goto, toast?}`.

**Wired action handlers** (in `index.ts`):
- `heal` — full health + food refill, action bar toast "<green>You're patched up.</green>". Used by Repair Tech.
- `start_quest` — placeholder, action bar toast. Quest system lands in Phase 7.

### Verification

After rebuilding the typedcraft jar + restarting Paper:
- Walk into the hub. 4 villagers stand at the corners, glowing softly, with floating multi-line MiniMessage nameplates.
- Right-click any → chest GUI opens with their dialog text. Vanilla villager trade UI does not appear.
- Click a choice (any of the colored dye icons in the bottom row) → dialog advances or closes.
- `Repair Tech > Heal me up` → action bar flashes confirmation, health/food refill.
- `Quest Officer > What's the mission?` → quest placeholder fires.
- Die in combat → "YOU DIED" title with credit-loss subtitle, immediate respawn at hub, chat broadcast, deathCount increments in `/voidborn stats`.

### MVP status

Per `ROADMAP.md`, MVP scope is Phases 0–4 + 9a. With this drop:

- Phase 0 ✓ (typedcraft events with cancellation)
- Phase 1 ✓ (bootstrap, sessions, tick, Mongo)
- Phase 2 ✓ (registries + zones)
- Phase 3 ✓ (combat, mobs, drops, custom damage)
- Phase 4 ✓ (XP curve, skills, HUD, /skills GUI, level-up FX)
- Phase 9a ✓ (death penalty, respawn at hub)

**MVP is complete.** The post-MVP track:
- Phase 5 ✓ (custom chunk generator — built ahead of schedule)
- Phase 6 (this drop) — NPCs + dialogue. **Phase 6b** (shops) and **6c** (named POIs / quest givers in tier zones) still open.
- Phase 7 — quests
- Phase 8 — gathering + crafting (BlockProtection PDC bypass for mineable nodes)
- Phase 9b–g — polish, FTUE, admin commands

Next session can pick any of those. The dialog action-handler scaffolding makes Phase 6b (shops) cheap — just add `action:open_shop:<shopId>` handlers.

---

## 2026-05-12 — Phase 6b (shops) + Phase 7 core (quests) + NPC stability

### NPC stability fixes

Reported: NPCs drifting around (pre-Slowness villagers from earlier code persisted across boots), double nameplates (old Display entities orphaned because we never tracked their UUIDs).

- `WorldStateRepo.npcs[npcId]` now stores `nameplateUuid?: string` alongside `entityUuid`.
- `NpcSpawner.ensureSpawned` is now **wipe-and-respawn on every boot**: removes the persisted entity + nameplate by UUID, then sweeps `Entity.getNearby` within 4 blocks of each NPC's location to delete orphan `TEXT_DISPLAY` and `VILLAGER` entities from earlier code revisions. Then spawns fresh. ~50ms at boot.
- NPCs now get `SLOWNESS` amplifier 250 (effectively frozen) in addition to `setNoAI(true)` — Paper 26 villagers have pathing residue that ignores `setAI(false)`.
- Nameplate `translation.y` 1.4 → 2.4 to clear the villager's head.

### Phase 6b — Shops

- `ShopSchema` (id, title, `forSale[]`, `buybacks[]`) + `ShopOfferSchema` (itemId, price, optional `minLevel: {skill, level}` gate). Buybacks reserved for Phase 6c.
- Seed: `data/shops/salvage_broker.json` (8 offers including level-gated weapons), `data/shops/synth_vendor.json` (stim packs).
- `economy/ShopMenu.ts` — 54-slot double-chest GUI. Top 5 rows = items for sale; locked offers render as `BARRIER`. Slot 49 = close. Filler everywhere else. Click → `PlayerRepo.transactCredits(-price)` atomic charge, give item, action-bar confirm + experience-orb sound. Insufficient funds → villager-no sound + refusal.
- Dialogues rewritten: Korr's "Show me what you have" → `action:open_shop:salvage_broker_shop`; Synthia's "Browse stim packs" → `action:open_shop:synth_vendor_shop`.
- `open_shop` action handler in `index.ts` — defers GUI open by 100ms to avoid race with the dialog menu close.

### Phase 7 — Quest core

- `QuestSchema` (id, title, description, giver, minLevel, steps[], rewards) + `QuestStepSchema` (discriminated union: `mobKill | talkTo | collectItem`; collectItem reserved) + `QuestRewardSchema` (credits, xp[], items[]).
- Seed: `data/quests/intro_signal.json` — kill 3 Scrap Drones → talk to Officer Vance → 50 credits + 100 Melee XP + 3 Stim Packs.
- Persistence: `db/models/quest.ts` + `db/repos/QuestRepo.ts`. Composite `_id = "<playerUuid>:<questId>"`.
- `PlayerSession.activeQuests: Map<questId, QuestStateDoc>` — hot-path cache. Hydrated on join from Mongo; mutated by QuestTracker; written to Mongo on every step advance.
- `quests/QuestTracker.ts`:
  - Subscribes to `MobTracker.onDeath` → advances mobKill steps for the killer's active quests.
  - Subscribes to `Player.InteractEntity` → advances talkTo steps (runs alongside DialogueEngine, no conflict).
  - On step complete: green "Step complete" title + next-step description.
  - On quest complete: gold "QUEST COMPLETE" title + chat broadcast + `UI_TOAST_CHALLENGE_COMPLETE` sound + rewards payment (credits, XP with full level-up FX, items).
- `start_quest` action handler in `index.ts` now calls `quests.start(playerUuid, questId)` for real.

### Commands

- New **`/quests`** (alias `/q`) — lists active quests with per-step `✔/·` checkboxes and counts. Text output via `Player.sendMessage`. GUI version deferred to Phase 7c.

### End-to-end flow (verifies whole chain)

1. Spawn at hub → 4 villagers at corners (rooted, single nameplate each).
2. Right-click Officer Vance → "I'll handle it" → quest accepted title.
3. `/quests` shows: `· Take down 3 Scrap Drones (0/3)`.
4. Walk to Rusted Plains, kill 3 drones → action bar `Faint Signal · 1/3` … `3/3` → green "Step complete" + next-step subtitle.
5. Right-click Officer Vance → "QUEST COMPLETE" + 50 credits + 100 Melee XP + 3 Stim Packs into inventory.
6. Right-click Korr → "Show me what you have" → shop opens, buy a Salvaged Blade for 100 credits.

### Open follow-ups

- Phase 6c: buyback (player sells to NPC).
- Phase 7b: `collectItem` quest step kind (inventory polling).
- Phase 7c: `/quests` GUI (replace text listing with a chest-GUI mission log).
- Phase 8: Mineable node blocks bypassing BlockProtection; Salvage/Scavenge XP on block break.

---

## 2026-05-12 — Phase 8 (Wynncraft-style mining nodes)

### Visual design

Per request: nodes are 3D mineral models displayed on/above the ground, mineable with a hold-to-mine timer + animation. Progress shown as a **floating TextDisplay above the node**, not a bossbar.

### Schema + seed

- `NodeSchema` (schemas.ts): id, displayName, displayMaterial (3D model), optional groundMaterial (deposit block), skill, tier, xp, miningTimeMs, respawnSeconds, drops, hand-picked positions.
- `NodeDropSchema`: itemId / amount / chance — multiple rows roll independently.
- Seed: 3 node types covering tiers 1–3.
  - `rust_vein` (T1, Salvage, 3s mine, 30s respawn) — raw iron over granite, 8 placements in Rusted Plains. Drops 1× rust_shard guaranteed + 40% chance second shard.
  - `shard_cluster` (T2, Salvage, 4.5s, 45s) — amethyst over calcite, 6 placements in Glasswastes. Drops drone_optic 60% + 2× rust_shard.
  - `reactor_capacitor` (T3, Salvage, 6s, 60s) — prismarine crystals over prismarine, 5 placements in Reactor Coast. Drops drone_optic + 25% void_filament.

Cross-reference validation extended to warn on unknown skill / item references per node.

### Runtime

**`gathering/NodeInstance.ts`** — runtime state per spawned node: instanceId, def, location, state (`active | depleted | mining`), itemDisplayUuid, nameplateUuid, respawnAt, miningPlayerUuid.

**`gathering/NodeSpawner.ts`**:
- At boot, iterates every NodeDef × position, queries `World.getHighestBlock` to find the surface Y, optionally places the `groundMaterial` deposit block, spawns an `ItemDisplay` (billboard CENTER, scale 0.7) floating ~0.7 above the surface with the mineral as its model, and a faint TextDisplay nameplate above it.
- `byDisplayUuid: Map<UUID, NodeInstance>` for O(1) lookup when MiningManager handles a click.
- `setDepleted(node, respawnSeconds)` removes both displays, sets a timeout to call `respawn()` which materializes a fresh instance at the same coords.

**`gathering/MiningManager.ts`** — the heart of Phase 8:
1. Subscribes to `Player.InteractEntity` (cancellable). Resolves clicked entity to a NodeInstance; rejects clicks on depleted/being-mined nodes; ignores if the player already has an active session.
2. **Spawns a TextDisplay above the node** with format:
   ```
   <displayName>
   <green>█████░░░░░░░░░░░░░░░ <yellow>25%
   ```
3. `updateInterval` (every 200ms): rerenders the progress text + emits BLOCK_CRUMBLE particles + plays BLOCK_STONE_HIT at randomized pitch. Also range-checks the player's `lastLocation` against the node — if they're > 5 blocks away or in another world, aborts with a "too far" toast.
4. `completeTimer` (at miningTimeMs): rolls drops, awards `def.xp` to `def.skill` via `addXp` (triggers level-up FX on threshold cross), gives items via `Player.give`, fires a BLOCK + FIREWORK particle burst + amethyst-chime sound, sends action-bar receipt summarizing drops and xp, then calls `spawner.setDepleted(node, def.respawnSeconds)`.
5. Aborts cleanly on `Player.Quit`, range-violation, or any other interrupt — the node returns to `active` state without consuming its respawn timer.

### Boot wiring

`index.ts` registers `NodeSpawner` after the dialogue/shop/quest stack:
```
const nodeSpawner = new NodeSpawner(bridge);
await nodeSpawner.ensureSpawned();
const mining = new MiningManager(bridge, sessions, nodeSpawner);
mining.install();
```

`registries: … 3 node types` lands in the boot log; `Node X mining nodes placed` after spawn.

### End-to-end verification flow

1. Boot voidborn → boot log includes `[Node] 19 mining nodes placed` (8 + 6 + 5 across tiers 1–3).
2. Walk into Rusted Plains. After ~60 blocks out, you should see a floating raw-iron mineral atop a granite block, with `<gray>Rust Vein` floating above it.
3. Right-click the mineral → progress bar appears, particle puffs + stone-hit clicks every ~200ms for 3 seconds.
4. On complete → firework + amethyst chime + action-bar: `<green>Mined Rust Vein</green> · +1 Rust Shard · +25xp salvage`. Salvage skill XP appears in `/skills`.
5. The mineral disappears for 30 seconds, then respawns at the same spot.
6. Walking >5 blocks from the node mid-mine aborts cleanly.
7. Multiple players can't mine the same node simultaneously — second arrival sees `<red>Someone's already on this</red>`.

### Open follow-ups (carry forward)

- Phase 8b: Scavenge equivalent (organic nodes — `wretch_corpse`, `bone_pile`, `void_root`), Hack equivalent (terminal nodes).
- Phase 8c: Quest `collectItem` step naturally feeds off mining drops (already structurally supported — needs a quest definition that uses it).
- Phase 6c: NPC buyback (player sells mining drops back to Korr).

---

## 2026-05-12 — Node spawn fixes + mob-spawn-Y fix + Phase 6c (buyback)

### Bug fixes

**Mining nodes weren't spawning + the one that did had the item inside the deposit block.**

Two root causes:
- `World.getHighestBlock` was failing silently for chunks not yet loaded near (0,0). Our default-y=65 fallback then buried far-zone nodes inside the procedural terrain (where surface is 70–80).
- The ItemDisplay anchor was at `surfaceY + 0.7`, which with scale 0.7 means the model's lower half overlapped the deposit block (block spans surfaceY → surfaceY+1).

Fixes:
- **New op `World.loadChunk`** (Kotlin + TS) — synchronously loads + generates a chunk, optional `forceLoad: true` to keep it resident across player movement.
- `NodeSpawner.materializeOne` now explicitly force-loads the chunk before any other calls and **logs failures** instead of swallowing them. No more silent buried nodes.
- ItemDisplay anchor bumped to `surfaceY + 1.5` — clearly floats above the block (sprite range ~surfaceY+1.15 .. +1.85 with scale 0.7).

**Mob nameplate "carrier entity not found" errors.**

Cause: MobSpawner spawned mobs at `target.y + 1`. On hilly procedural terrain, the player's Y is a bad proxy for the spawn (x,z)'s surface — mob suffocates inside a hill mid-RPC, between `entity.spawn` and `entity.addPassenger(nameplate)`.

Fix: MobSpawner now calls `World.getHighestBlock` for the spawn (x,z) and uses `surfaceY + 1` as the spawn Y. Falls back to `target.y` only if the chunk isn't loaded (rare for player-adjacent spawn radius).

### Phase 6c — Buyback (sell to NPC)

Players now have a credit sink for mining drops. ShopMenu rebuilt as a split-chest:

```
┌──────────────────────────────────────┐
│ Row 1-3 (slots 0..26)   BUY (forSale)│
├──────────────────────────────────────┤
│ Row 4   (27..35)        INFO + Close │
├──────────────────────────────────────┤
│ Row 5-6 (36..53)        SELL (buyback)│
└──────────────────────────────────────┘
```

- Info row: emerald "BUY" tab (slot 27), barrier Close (slot 31), gold "SELL" tab (slot 35).
- BUY click → `tryBuy` (unchanged from Phase 6b).
- SELL click → `trySell`:
  1. `Player.getInventory` to count owned stacks of the offered material.
  2. If 0 → action-bar refusal + villager-no sound.
  3. Else → `Player.removeItem(amount:1)` THEN `PlayerRepo.transactCredits(+price)`. Ordering matters: remove-first means a Mongo failure shorts the player one item (minor), while credit-first would let `removeItem`'s silent no-op grant credits without consuming the item (exploit).
  4. Confirm via gold action-bar + villager-yes sound.

**Korr's buybacks**: `rust_shard` @ 3c, `drone_optic` @ 8c, `void_filament` @ 25c. Mining loop now closes: walk to Rusted Plains → mine 3 rust veins → return to Korr → sell shards for cumulative credits.

### Verification flow

After full Paper restart (nodes need fresh chunks):
1. `[Node] 19 mining nodes placed` in boot log — all 19 spawn now, including the ones at distance 1100 in Reactor Coast.
2. Walk up to a Rust Vein — RAW_IRON model **floats fully above** the granite deposit block.
3. Mine for 3s → +1-2 rust shards delivered.
4. Right-click Korr → "Show me what you have" → split-chest opens.
5. Bottom rows show buybacks. Click rust_shard → action bar "<gold>Sold Rust Shard · +3c · X total</gold>".
6. Sell three shards → credits incremented. `/voidborn stats` shows the running total.

### Still open

- Phase 7b: `collectItem` quest step kind. The quest infrastructure supports it (schema exists), but no QuestTracker hook polls inventory. Cheapest implementation: when a player mines a node, advance any active mobKill-style step that matches the drop's itemId (i.e. don't poll — push-based).
- Phase 7c: `/quests` GUI.
- Phase 8b: Scavenge / Hack node families.
- Phase 9b–g: polish, FTUE, admin commands.

---

## 2026-05-12 — Mining click-fix + sell-fix + starter kit

### Bugs fixed

**Selling didn't actually take the item.** Bukkit's `Inventory.removeItem(stack)` matches by `isSimilar` which compares metadata; our items carry custom display names + lore so a plain `ItemStack(material, amount)` wouldn't match any of the player's stacks → no-op → free credits exploit. Rewrote `Player.removeItem` in Kotlin to iterate inventory contents and match by `Material` only, ignoring metadata. Returns `{ok, removed}` so callers can verify.

**Mining nodes didn't react to right-click.** Paper Display entities have no hitbox; the click ray passes through them. Adopted Paper's `INTERACTION` entity (1.19.4+):
- New `Entity.setInteractionSize` typedcraft op — sets `interactionWidth`, `interactionHeight`, `responsive` on a Paper `Interaction` entity.
- `NodeSpawner.materializeOne` now spawns an `INTERACTION` entity at the node location with width=1.5, height=1.6, alongside the visible ItemDisplay. Maps BOTH UUIDs to the node via a unified `byEntityUuid: Map<UUID, NodeInstance>`.
- `MiningManager` renamed `resolveByDisplayUuid` → `resolveByEntityUuid`. Routes whether the click hits the Interaction (the actual hitbox) or the Display.
- On `setDepleted` / `respawn`, both entities are cleaned up + the map is cleared.

**"Mining cancelled — too far from the node" false-positives.** Root cause: `session.lastLocation` is only updated on chunk-cross Player.Move events (Phase 2 filter to keep the bridge cheap). Within a chunk, the cached location can be 15+ blocks stale, so even standing on top of a node the range check fails. Fix: `MiningManager.tickFx` now fetches the player's live position via `Player.get` each tick. Side benefit: opportunistically refreshes `session.lastLocation` for other subsystems. Cost: one extra RPC per 200ms during active mining sessions (bounded by mining time).

**Particle name compatibility.** `BLOCK_CRUMBLE` may not exist on this Paper build, and `BLOCK` requires block-data params we weren't passing. Swapped to `POOF` for the per-tick puff and `EXPLOSION` for the completion burst — both data-less and stable across versions.

### Starter kit

New items in `items.json`:
- `salvage_pick` — Starter Salvage Pick (WOODEN_PICKAXE, cosmetic — mining doesn't gate on tool, but flavor + future progression).
- `scrap_dagger` — Scrap Dagger (WOODEN_SWORD, melee tier 1 baseline).

`PlayerStateDoc.starterKitGiven: boolean` (default false). Defaults `false` on `blankPlayerState` so first-join detection is "did we already grant it" without needing a separate `firstJoinedAt` field.

`SessionManager.giveStarterKit`:
- Sets `starterKitGiven = true` FIRST (defensive — avoids double-grant if Player.Join fires twice via reconnect race).
- Waits 750ms for the teleport-to-hub to land so items appear visibly after spawn.
- Walks `STARTER_KIT` (`salvage_pick`, `scrap_dagger`, 3× `stim_pack`), calls `Player.give` for each.
- Sends a gold "VOIDBORN" welcome title + chat hint pointing at Officer Vance.

### End-to-end after fixes

1. Boot → 19 mining nodes spawn at correct surface Y, model floats clearly above the deposit block.
2. New player joins → spawn at hub → 750ms later, welcome title + starter kit appears (salvage pick + scrap dagger + 3 stim packs).
3. Right-click a Rust Vein → mining bar appears, particles + sound for 3 seconds, no false "too far" cancel.
4. Drop into inventory. Walk back to Korr.
5. Right-click Korr → "Show me what you have" → split chest.
6. Click rust_shard in the bottom (sell) row → action bar `<gold>Sold Rust Shard · +3c · X total</gold>`, the actual rust_shard stack in inventory decrements correctly now.