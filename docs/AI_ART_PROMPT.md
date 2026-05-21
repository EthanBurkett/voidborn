# Voidborn — AI Art Generation Prompts

This document feeds image-generative AI (Midjourney v6+, DALL·E 3, Stable
Diffusion + Pixel Art LoRA, Scenario.gg, etc.) to produce the resource-pack
assets for Voidborn. Use the **Master Prompt** as your style preamble, then
append the **per-item brief** for each asset.

Output target: **16×16 PNG with transparent background, Mojang 1.21 pixel-art
style** unless otherwise noted (blocks: 16×16 tileable; mob skins: per-mob
UV layouts; GUI: variable per element).

---

## 1. Master prompt (style preamble)

Paste this block at the start of every generation. It locks the visual
language.

```
A single Minecraft pixel-art item icon, 16x16 pixels, viewed at a 45-degree
isometric angle facing top-right. Sharp pixel edges, no anti-aliasing, no
gradients within pixels. Limited palette of ~12 colors. Hard 1-pixel black
or near-black outline around the silhouette and major internal feature edges.
Subtle 1-pixel shadow on the lower-right and slightly darker tones on the
underside; the lighter tones on the upper-left to imply a top-left light
source. Solid transparent background (alpha 0). Style matches vanilla
Minecraft 1.21 textures — chunky, readable, hand-painted-pixel look. NO
border. NO outer frame. NO multiple items in frame. NO text. NO watermarks.
NO UI chrome. Subject is the only object in frame, centered, occupying ~12
of the 16 pixels.

Universe: "Voidborn" — a sci-fi salvage MMO. Worn industrial decay meets
reality-fracture corruption. Color hierarchy by tier:
  T1 (Rusted Plains)   — burnt orange, rust, oxidized iron, dust gray
  T2 (Glasswastes)     — pale white, frost blue, calcite, smooth quartz sheen
  T3 (Reactor Coast)   — magenta-pink, neon lime, copper green, leaking glow
  T4 (Bonefield)       — ivory white, soul-fire blue accents, ochre
  T5 (Voidedge)        — pitch black, deep violet, sculk teal-cyan glow, broken-reality cracks

Every weapon shows visible wear: scratches, exposed bolts, taped grips,
exposed inner workings. Nothing should look factory-fresh.
```

### Negative-prompt block (Stable Diffusion-style models)

```
3d render, blurry, jpeg artifacts, watermark, signature, frame, border, text,
ui chrome, multiple items, scene, background, isometric room, smooth shading,
anti-aliased, high resolution, photorealistic, vector art, flat shading,
modern game ui, sword stuck in stone, cluttered, two-handed grip
```

---

## 2. Per-item briefs

Format: `id` — one-sentence visual description. Append after the master prompt.

### Materials (gathered, stack)

| id | Brief |
|---|---|
| `rust_shard` | A jagged splinter of red-orange oxidized iron, ~3cm length, sharp uneven edges, flecks of clean metal at the breakpoint. T1 palette. |
| `drone_optic` | A cracked circular sensor lens, blue-cyan central iris with a hairline crack across, brass-rim casing scuffed and dented. T2 palette. |
| `void_filament` | A coiled wisp of fraying violet thread, looking half-physical and half-shadow, with a faint magenta inner glow. T4 palette. |
| `coolant_cell` | A pill-shaped capsule of pale teal liquid with a leaking blue glow, copper end-caps, hairline frost on the outer glass. T3. |
| `bone_fragment` | An ivory bone splinter, hollowed, faintly soul-fire-blue at the marrow tip, surface fissures running lengthwise. T4. |
| `sculk_mote` | A pulsing teal-cyan organic node, irregular shape, faint glow rays emanating from its core. T5. |
| `reality_fragment` | A floating triangular shard of broken space — purple-black with neon violet edges, slight refraction/glitch artifacting. T5. |

### Consumables

| id | Brief |
|---|---|
| `stim_pack` | A small red medical syringe with a fluid-filled chamber, brass needle, lab-tape label that reads ▮▮▮. Industrial first-aid. T1. |
| `stim_pack_mk2` | Same syringe but with a larger glowing fluid chamber, copper coil wrap, and a small green LED on the plunger. T3. |
| `stim_pack_mk3` | Twin-chamber injector pistol — chrome with a deep cyan glow inside, an iris vent on the side. T4 (future). |
| `stim_boost` | A red stimulant ampoule, glass vial with an orange flame icon etched in. Implied buff: attack power. T2 (future). |
| `stim_aegis` | A blue stimulant ampoule, glass vial with a shield icon etched in. Implied buff: defense. T2 (future). |
| `synth_rations` | A foil-wrapped square ration brick with a peeling Voidborn-logo wrapper, edges showing dehydrated brown food underneath. T1 (future). |
| `power_cell` | A double-A-sized power cell with copper end terminals and a glowing yellow-green core visible through a slit. T2 (future). |

### Weapons — Melee

| id | Brief |
|---|---|
| `salvaged_blade` | A short sword forged from a scrapyard rebar — rust-orange blade with crude grinding marks, leather-strip handle taped over with electrical tape, exposed bolt at the pommel. T1. |
| `vibroblade` | A sleeker T2 sword — chrome blade with a thin lime-glow seam running its length where the vibrating edge meets, brass cross-guard, polymer grip. T2 (future). |
| `shockblade` | A T3 sword — deep blue-violet blade arcing with crackling yellow electrical filaments, dual conductor rails along the spine, copper-wrapped grip. T3. |
| `voidcutter` | A T4 cleaver — bone-white blade with a serrated soul-fire-blue edge that seems to bleed shadow, skull-pommel. T4 (future). |
| `annihilator` | A T5 black-blade greatsword — obsidian core with reality-cracks running through it like glowing purple veins, the blade looks unstable, an unfocused glow halo. T5 (future). |
| `salvage_pick` | A jury-rigged pickaxe — head made of two welded chunks of iron, shaft is rebar wrapped in cable, a small LED taped to the head. Used for Salvage skill. T1 (future). |
| `bone_saw` | A handheld circular saw with a serrated bone-blade disc, copper trim, pull-cord starter. Used for Scavenge skill. T1 (future). |

### Weapons — Marksman

| id | Brief |
|---|---|
| `scrap_bow` | A salvaged-tube bow — bent iron pipe limbs, paracord bowstring, electrical-tape grip. The whole thing looks like it was assembled in 20 minutes. T1. |
| `recurve_bow` | A T2 recurve composite bow — pale steel limbs with a frost-glow seam, foam grip, sight peep at the riser. T2 (future). |
| `compound_cannon` | A T3 mech-bow with a compound pulley system, glowing magenta cabling, a glowing power-cell slotted into the riser. T3 (future). |
| `void_sniper` | A T4 long rifle-bow hybrid — slender black barrel-blade, ivory stock with soul-fire-blue accents, scope with a glowing crosshair. T4 (future). |
| `reality_splitter` | A T5 bow that looks half-broken/half-glitched — the bowstring is a strand of violet reality-fracture, the limbs appear to flicker in and out of phase. T5 (future). |

### Weapons — Tech (magic equivalent)

| id | Brief |
|---|---|
| `fracture_wand` | A T2 short rod — black obsidian core wrapped in copper wire, glowing magenta runic node at the tip, leather wrist-strap. T2. |
| `echo_staff` | A T3 long staff — chrome shaft with three lime-glow focusing rings, top-mounted oscillator antenna, magenta-glowing power-cell base. T3 (future). |
| `reality_lance` | A T4 lance — bone-haft with soul-fire-blue runes glowing along it, the tip is a focusing crystal that emits a slow lazy pulse. T4 (future). |
| `voidedge_mantle` | A T5 hand-worn glove device — obsidian gauntlet plates over violet under-cloth, a fist-mounted reality-fragment dial that glows with shifting cyan-purple energies. T5 (future). |

### Armor — Patchwork set (T1) — current

For armor pieces, render at **16×16 each** as held in inventory:

| id | Brief |
|---|---|
| `patchwork_helmet` | A salvaged riot helmet — dented iron shell, cracked visor, frayed chinstrap, voidborn-logo decal half-scraped off. T1 palette. |
| `patchwork_chestplate` | A riveted iron breastplate stitched together from three salvage panels, exposed shoulder straps, one panel slightly off-color (replacement piece). T1. |
| `patchwork_leggings` | Welded iron-plate leg guards over canvas pants, rivets visible, mud and rust streaking along the lower edge. T1. |
| `patchwork_boots` | Heavy iron-toed boots, scuffed cap, frayed laces, mud caked into the treads. T1. |

### Armor — Future tier sets

For each tier, produce a 4-piece set. Naming convention: `<tier_name>_<slot>`.

| Tier | Set name | Visual notes |
|---|---|---|
| 2 | **Scout's Plate** | Pale steel with cyan reflective stripes, lighter than patchwork, padded undersuit visible at joints. |
| 3 | **Strider Plate** | Magenta-trimmed copper plates with embedded coolant tubing visible at the joints; backplate has an exposed power core. |
| 4 | **Bone-walker Plate** | Ivory bone-plated armor over a soul-blue under-mesh, asymmetric, ritualistic etchings on the chest. |
| 5 | **Voidwalker Plate** | Pitch-black obsidian segments riveted over a violet under-suit that flickers; reality-cracks visible across the chestplate. |

### Keys / quest items

| id | Brief |
|---|---|
| `arena_token` | A circular Voidborn-logo coin in tarnished gold, ornate rim with sci-fi runes, mid-relief profile of an unknown helmet on the face. |
| `mission_token` | A clear holographic ID card, blue-glowing edge, faint pixelated portrait visible on the face. T2 (future). |
| `faction_sigil_t1` | A small embossed bronze badge with the Rusted Plains zone glyph. T1 (future). |
| `voidedge_key` | A obsidian-and-quartz keycard with a slot of pure violet light, edges flickering. T5 (future). |

### Currency

| id | Brief |
|---|---|
| `credits_small` | A small octagonal silver coin with the Voidborn glyph stamped on the face, edge milling. Used as the 1-credit stack icon. |
| `credits_stack` | A small stacked tower of three octagonal coins. Used as the >1 stack icon. |
| `credits_chip` | A single denomination chip — circuit-board green PCB with the Voidborn glyph and contact pads. Used for high-value stacks. |

### Crafting workstations (block-display 3D models)

These render as small 3D voxel models, ~32x32x32, isometric:

| id | Brief |
|---|---|
| `fabricator_bench` | A workbench with a holographic frame on the right side; left half is a tool-laden bench. Pulsing copper-orange power conduits along the base. |
| `synthesizer` | A round vat-like structure with a glowing pale-green fluid visible through a top porthole, brass pipes feeding it from the back. |
| `repair_bay` | A wall-mounted machine with two mechanical arms holding a frame; sparks fly from one elbow joint. Industrial yellow-and-black hazard stripes on the side. |
| `terminal_kiosk` | A floor-standing data terminal — black cabinet with a glowing teal monitor, dirty keyboard tray, antennae and tape-patches on the casing. Used for Hack skill. |
| `quest_board` | A weathered metal corkboard mounted on two posts; faded paper missions pinned with rivets; one digital display panel on the lower-right. |

### Mob skins (per-mob UV textures, 64×64 base for zombie family)

These need to match Mojang's vanilla mob UV layout but with our texture overlay applied. Provide the texture sheet rendered as if a flat unwrapped UV:

| Mob id | Brief |
|---|---|
| `scrap_drone` | A zombie skin reskinned — head replaced with a corroded sphere-helmet that has one glowing red eye-slit, body is patchwork iron plates over a rusted endoskeleton, exposed wiring at the joints. |
| `scuttler` | A spider skin — chassis is brass-and-copper with an exposed magenta power core in the abdomen; six legs are chrome-tipped with hydraulic pistons. |
| `wretch` | A husk skin — humanoid with a smooth ivory-bone helmet, soul-blue mesh body suit, ragged tatters around the hips, soul-fire glow at the joint cracks. |
| `shard_walker` | A stray (skeleton) reskin — pale-white frame, calcite-shard spikes embedded in the shoulders and skull, frost-blue eye sockets. |
| `heavy_drone` | A piglin-brute reskin — towering chrome-and-gold mech with a magenta visor strip; one hand is a salvage-clamp, the other a rebar mace. |
| `fracture_wraith` | A wither-skeleton reskin — obsidian endoskeleton wreathed in violet-reality cracks, eye-sockets bleed cyan-purple smoke. |

### GUI elements (variable size)

| id | Brief / dimensions |
|---|---|
| `gui_chest_voidborn` | A 176×176 (vanilla chest) reskin: dark titanium frame with magenta-glowing rivets, neon-thin panel lines, "VOIDBORN" small-caps glyph in the title bar. The slot grid stays at vanilla coordinates. |
| `gui_skills_header_banner` | A 162×16 banner element with the Voidborn glyph centered, used as the title strip of the /skills menu. |
| `bossbar_zone_t1` | A custom bossbar fill texture, 182×5: rusted-orange gradient with grime striations. (One per tier.) |
| `xpbar_fill_melee` | A 91×5 XP-bar fill texture: red-orange with a 1-pixel inner glow line. (One per skill.) |
| `cursor_void` | A custom mouse cursor icon — 16×16, a violet reality-fracture crosshair. |

### Particle textures (16×16, often animated 1×N sprite strips)

| id | Brief |
|---|---|
| `particle_credit_pickup` | A small sparkle of cyan-magenta, fading. Animated 4-frame strip. |
| `particle_skill_levelup` | A larger orange-gold burst with white core, animated 8-frame strip ramping outward then fading. |
| `particle_void_drip` | A violet droplet that streaks downward leaving a fading after-image. 6-frame strip. |
| `particle_salvage_spark` | A welding-spark — bright white center, orange streak, animated 4-frame trail. |

### Sound icons (32×32 for music-disc menu)

| id | Brief |
|---|---|
| `disc_voidedge_theme` | A music disc in deep violet with a swirl of reality-cracks across the face; off-center label reading "VOIDEDGE / track 01" in 5-pixel font. |
| `disc_hub_ambience` | A music disc in pale steel with a Voidborn logo etched in the center; faintly worn from countless plays. |

---

## 3. Future content roadmap (placeholders for things we haven't built yet)

When new items land in [items.json](../src/data/items.json), copy the format
from §2 and slot them in by tier. Categories the AI should anticipate
producing:

- **Combat consumables**: stim variants per tier, antidotes, stat-buff vials
- **Crafting components**: ingots of every tier, refined cores, lenses, capacitors
- **Cosmetic items**: hats, capes, particle trails, glowing eye overlays
- **Pet items**: tame-able drone companions (mini scrap drones)
- **Vehicle items**: jetpack module, glider wing, salvage skiff
- **Faction tokens**: per-quest-line emblem
- **Recipe-unlock items**: schematic papers, holo-disks
- **Daily / event drops**: holiday-skinned variants of base items

Maintain the **per-tier color hierarchy** ruthlessly — players should know a
T4 item from a T1 at a glance.

---

## 4. Tooling tips

- **Midjourney**: use `--ar 1:1 --style raw --weird 0` for crisp pixel output, then upscale to 256×256 and downscale with nearest-neighbor in any image editor to 16×16.
- **Stable Diffusion**: use the [pixel art LoRA by Pure Joy](https://civitai.com/models/120096) or PixelArtXL with weight 0.8–1.0, sampler DPM++ 2M Karras, 25 steps, CFG 7.
- **DALL·E 3**: prepend `"Single 16x16 pixel art game icon: ..."` — DALL·E 3 tends to over-render; you'll need to downsample.
- **Scenario.gg**: train a Voidborn-specific model once with ~20 hand-curated reference images; subsequent generations will be far more consistent than zero-shot.

After generation, every asset needs:
1. Downscale to 16×16 with **nearest-neighbor** interpolation.
2. Hand-clean any anti-aliasing or stray pixels in Aseprite / Photoshop.
3. Normalize the palette across a tier so all T1 items share the same rust-tone variants.
4. Save as PNG with proper alpha. Drop into `pack/assets/voidborn/textures/item/<id>.png`.

---

## 5. Resource pack scaffold (for when art is ready)

A reference layout (don't author this until you have actual textures):

```
voidborn-pack/
├── pack.mcmeta
├── pack.png                                 # 64×64 pack icon
└── assets/
    ├── minecraft/
    │   └── models/
    │       └── item/
    │           ├── iron_sword.json          # routes custom_model_data → voidborn:item/<id>
    │           ├── bow.json
    │           ├── blaze_rod.json
    │           ├── netherite_axe.json
    │           ├── iron_helmet.json
    │           ├── iron_chestplate.json
    │           ├── iron_leggings.json
    │           ├── iron_boots.json
    │           └── ... (one for each base material in items.json)
    └── voidborn/
        ├── textures/
        │   └── item/
        │       ├── rust_shard.png
        │       ├── salvaged_blade.png
        │       └── ... (one per id in items.json)
        └── models/
            └── item/
                ├── rust_shard.json          # references voidborn:item/rust_shard
                └── ...
```

Each Voidborn item in [items.json](../src/data/items.json) gets a
`customModelData: N` field. The base-material model JSON overrides that N
→ the voidborn model → the voidborn texture. Standard Minecraft CMD pattern.

---

## 6. Bulk-generation script (for AI batch tools)

```
For each entry in items.json:
  prompt = MASTER_PROMPT + "\n\nSubject: " + brief(entry.id)
  output = generate(prompt, size=512×512, seed=hash(entry.id))
  downscaled = nearest_neighbor_resize(output, 16, 16)
  save("pack/assets/voidborn/textures/item/" + entry.id + ".png", downscaled)
```

Seeding per-id keeps regenerations reproducible. If you commit the seed
table alongside the brief, future contributors can re-derive every asset.
