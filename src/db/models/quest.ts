import { Schema, model } from "mongoose";

/**
 * Mongoose schema for `questStates`. `_id` is the deterministic composite
 * "<playerUuid>:<questId>" (unique constraint comes free with the primary key).
 * `versionKey: false` — we use full-doc replace on flush, no OCC needed.
 */
const QuestStateSchema = new Schema(
  {
    _id: { type: String, required: true },
    playerUuid: { type: String, required: true, index: true },
    questId: { type: String, required: true, index: true },
    status: { type: String, required: true },
    stepProgress: { type: Schema.Types.Mixed, default: () => ({}) },
    startedAt: { type: Number, required: true },
    completedAt: { type: Number, required: false },
  },
  { versionKey: false }
);

export const QuestStateModel = model(
  "QuestState",
  QuestStateSchema,
  "questStates"
);
