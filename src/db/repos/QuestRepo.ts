import { QuestStateModel } from "../models/quest";
import { questStateId, type QuestStateDoc } from "../../quests/QuestState";

/**
 * Repository over the `questStates` collection. Composite `_id` of
 * "<playerUuid>:<questId>" gives us deterministic upserts without a
 * separate uniqueness index.
 */
export const QuestRepo = {
  async getActiveFor(playerUuid: string): Promise<QuestStateDoc[]> {
    const docs = await QuestStateModel.find({
      playerUuid,
      status: "active",
    }).lean<QuestStateDoc[]>();
    return docs;
  },

  async get(playerUuid: string, questId: string): Promise<QuestStateDoc | null> {
    return QuestStateModel.findById(questStateId(playerUuid, questId)).lean<QuestStateDoc | null>();
  },

  async upsert(doc: QuestStateDoc): Promise<void> {
    await QuestStateModel.replaceOne({ _id: doc._id }, doc, { upsert: true });
  },

  async syncIndexes(): Promise<void> {
    await QuestStateModel.syncIndexes();
  },
};
