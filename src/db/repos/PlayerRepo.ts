import { blankPlayerState, type PlayerStateDoc } from "../../players/PlayerState";
import { PlayerModel } from "../models";

/**
 * Repository over the `players` Mongo collection, backed by a Mongoose model.
 * All reads use `.lean()` so callers get plain JS objects matching the
 * `PlayerStateDoc` contract, not hydrated Mongoose documents.
 */
export const PlayerRepo = {
  /** Fetch by UUID, or create + insert a blank doc if missing. */
  async loadOrCreate(uuid: string, name: string): Promise<PlayerStateDoc> {
    const found = await PlayerModel.findById(uuid).lean<Partial<PlayerStateDoc> | null>();
    if (found) {
      // `.lean()` skips schema defaults — older docs may be missing fields we
      // added later. Layer the loaded values over a blank doc so callers
      // always see the full shape.
      const blank = blankPlayerState(uuid, name);
      const merged: PlayerStateDoc = {
        ...blank,
        ...found,
        _id: uuid,
        name,
        // Object/array fields need explicit fallbacks because `?? {}` doesn't
        // help when the property exists-but-undefined.
        skills: found.skills ?? blank.skills,
        vault: found.vault ?? blank.vault,
      };
      if (merged.name !== name) {
        await PlayerModel.updateOne({ _id: uuid }, { $set: { name } });
      }
      return merged;
    }
    const fresh = blankPlayerState(uuid, name);
    await PlayerModel.create(fresh);
    return fresh;
  },

  /**
   * Bulk-write any number of dirty player docs. Returns the count actually
   * persisted. `replaceOne` with `upsert:true` is the cleanest semantic
   * for our session model — sessions own the in-memory copy and we just
   * persist whatever they currently hold.
   */
  async flushMany(docs: PlayerStateDoc[]): Promise<number> {
    if (docs.length === 0) return 0;
    const res = await PlayerModel.bulkWrite(
      docs.map((d) => ({
        replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true },
      })),
      { ordered: false }
    );
    return (res.modifiedCount ?? 0) + (res.upsertedCount ?? 0);
  },

  /**
   * Atomic credit transaction. `delta` may be negative (charge) or positive
   * (refund/reward). Uses `findOneAndUpdate` + `$inc` with a `$gte` precondition
   * so we never go below zero on a charge. Returns the new balance, or null
   * if the precondition failed (insufficient funds or missing player).
   */
  async transactCredits(
    uuid: string,
    delta: number,
    kind: "credits" | "bankedCredits" = "credits"
  ): Promise<number | null> {
    if (delta === 0) {
      const doc = await PlayerModel.findById(uuid, { [kind]: 1 }).lean<
        Record<string, number> | null
      >();
      return doc ? (doc[kind] ?? null) : null;
    }
    const filter: Record<string, unknown> = { _id: uuid };
    if (delta < 0) filter[kind] = { $gte: -delta };
    const updated = await PlayerModel.findOneAndUpdate(
      filter,
      { $inc: { [kind]: delta } },
      { new: true, projection: { [kind]: 1 } }
    ).lean<Record<string, number> | null>();
    return updated ? (updated[kind] ?? null) : null;
  },

  /**
   * Mongoose creates declared indexes on first model use, but the call is
   * fire-and-forget. We await it explicitly here so boot doesn't race the
   * first query against a not-yet-indexed collection.
   */
  async createIndexes(): Promise<void> {
    await PlayerModel.syncIndexes();
  },
};
