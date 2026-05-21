/**
 * Persistent shape of a single player-quest pairing. Stored in the
 * `questStates` Mongo collection, indexed by (playerUuid, questId).
 *
 * Status lifecycle:
 *   active   → in progress
 *   complete → all steps finished + rewards paid out
 *   failed   → reserved for future "timed" quests; not used today
 */
export interface QuestStateDoc {
  _id: string; // "<playerUuid>:<questId>"
  playerUuid: string;
  questId: string;
  status: "active" | "complete" | "failed";
  /** stepId → progress count (or 0/1 for boolean steps). */
  stepProgress: Record<string, number>;
  startedAt: number;
  completedAt?: number;
}

export function questStateId(playerUuid: string, questId: string): string {
  return `${playerUuid}:${questId}`;
}
