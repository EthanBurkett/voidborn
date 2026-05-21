import { WorldStateModel } from "../models";

const SINGLETON_ID = "_singleton";

export interface WorldStateDoc {
  _id: string;
  spawnHubBuilt: boolean;
  /** NPC entity UUIDs by npcId. Persisted across reloads. */
  npcs: Record<
    string,
    {
      entityUuid: string;
      /** Floating-nameplate Display UUID. Persisted so we can clean it up on
       *  respawn — otherwise stale displays accumulate across boots. */
      nameplateUuid?: string;
      world: string;
      x: number;
      y: number;
      z: number;
    }
  >;
  /** Chunks that have already been biome-overlaid, keyed by "world:x,z". */
  chunksSkinned: string[];
  updatedAt: number;
}

const BLANK: Omit<WorldStateDoc, "_id"> = {
  spawnHubBuilt: false,
  npcs: {},
  chunksSkinned: [],
  updatedAt: 0,
};

export const WorldStateRepo = {
  async load(): Promise<WorldStateDoc> {
    const found = await WorldStateModel.findById(SINGLETON_ID).lean<Partial<WorldStateDoc> | null>();
    if (found) {
      // `.lean()` doesn't apply schema defaults to fields missing from older
      // docs. Normalize every read so callers always see a complete shape.
      return {
        _id: found._id ?? SINGLETON_ID,
        spawnHubBuilt: found.spawnHubBuilt ?? false,
        npcs: found.npcs ?? {},
        chunksSkinned: found.chunksSkinned ?? [],
        updatedAt: found.updatedAt ?? Date.now(),
      };
    }
    const fresh: WorldStateDoc = { _id: SINGLETON_ID, ...BLANK, updatedAt: Date.now() };
    await WorldStateModel.create(fresh);
    return fresh;
  },

  async markSpawnHubBuilt(): Promise<void> {
    await WorldStateModel.updateOne(
      { _id: SINGLETON_ID },
      { $set: { spawnHubBuilt: true, updatedAt: Date.now() } }
    );
  },

  async setNpc(
    npcId: string,
    info: {
      entityUuid: string;
      nameplateUuid?: string;
      world: string;
      x: number;
      y: number;
      z: number;
    }
  ): Promise<void> {
    await WorldStateModel.updateOne(
      { _id: SINGLETON_ID },
      { $set: { [`npcs.${npcId}`]: info, updatedAt: Date.now() } }
    );
  },

  async addSkinnedChunk(world: string, cx: number, cz: number): Promise<void> {
    await WorldStateModel.updateOne(
      { _id: SINGLETON_ID },
      {
        $addToSet: { chunksSkinned: `${world}:${cx},${cz}` },
        $set: { updatedAt: Date.now() },
      }
    );
  },
};
