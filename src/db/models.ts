/**
 * Mongoose schemas and models for Voidborn.
 *
 * Design notes:
 *   - Schemas validate at write time and create indexes. Reads go through
 *     `.lean()` for plain JS objects we can mutate freely in `PlayerSession`.
 *   - `_id` is a UUID string, not an ObjectId. Always override the default.
 *   - We use `Mixed`/plain object types for nested maps (e.g. `skills`)
 *     instead of Mongoose Map, so `.lean()` returns ergonomic `Record<>`s.
 *   - `versionKey: false` — we use full-doc replace on flush, no optimistic
 *     concurrency.
 *   - The TS-side source of truth is `players/PlayerState.ts` (`PlayerStateDoc`).
 *     Repos cast lean results to that type.
 */

import { Schema, model } from "mongoose";

// -------------------- Player --------------------

const PlayerSchema = new Schema(
  {
    _id: { type: String, required: true }, // Bukkit UUID
    name: { type: String, required: true, index: true },
    credits: { type: Number, required: true, default: 0 },
    bankedCredits: { type: Number, required: true, default: 0 },
    // Record<skillId, {level, xp}>. Stored as a plain object so .lean()
    // returns it as Record<string, ...> instead of a Mongoose Map.
    skills: { type: Schema.Types.Mixed, default: () => ({}) },
    deathCount: { type: Number, required: true, default: 0 },
    killCount: { type: Number, required: true, default: 0 },
    createdAt: { type: Number, required: true },
    lastSeen: { type: Number, required: true, index: -1 },
    pvpEnabled: { type: Boolean, required: true, default: false },
    pvpToggleAvailableAt: { type: Number, required: true, default: 0 },
    vault: {
      type: [
        {
          _id: false,
          itemId: { type: String, required: true },
          amount: { type: Number, required: true },
        },
      ],
      default: () => [],
    },
  },
  { versionKey: false }
);

export const PlayerModel = model("Player", PlayerSchema, "players");

// -------------------- World state (singleton) --------------------

const WorldStateSchema = new Schema(
  {
    _id: { type: String, required: true }, // "_singleton"
    spawnHubBuilt: { type: Boolean, required: true, default: false },
    // Record<npcId, NpcInfo>. Plain object for the same .lean() reason.
    npcs: { type: Schema.Types.Mixed, default: () => ({}) },
    chunksSkinned: { type: [String], default: () => [] },
    updatedAt: { type: Number, required: true, default: 0 },
  },
  { versionKey: false }
);

export const WorldStateModel = model("WorldState", WorldStateSchema, "worldState");
