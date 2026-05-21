import type { PlayerStateDoc } from "../players/PlayerState";
import { levelForXp, MAX_LEVEL } from "./xpTable";

export interface LevelUpEvent {
  skillId: string;
  fromLevel: number;
  toLevel: number;
  newXp: number;
}

/**
 * Mutates `state.skills[skillId]` by adding `amount` XP. Returns a
 * LevelUpEvent iff the level changed, otherwise null. Caller decides whether
 * to fire FX (Phase 4 takes that over).
 *
 * Idempotent and pure relative to its inputs — easy to test.
 */
export function addXp(
  state: PlayerStateDoc,
  skillId: string,
  amount: number
): LevelUpEvent | null {
  if (amount <= 0) return null;
  const existing = state.skills[skillId] ?? { level: 1, xp: 0 };
  if (existing.level >= MAX_LEVEL) {
    // Still accumulate XP so leaderboards work; no level-up event.
    state.skills[skillId] = { level: MAX_LEVEL, xp: existing.xp + amount };
    return null;
  }
  const newXp = existing.xp + amount;
  const newLevel = levelForXp(newXp);
  state.skills[skillId] = { level: newLevel, xp: newXp };
  if (newLevel > existing.level) {
    return {
      skillId,
      fromLevel: existing.level,
      toLevel: newLevel,
      newXp,
    };
  }
  return null;
}

/** Read-only helper; returns 1 if the skill hasn't been touched. */
export function skillLevel(state: PlayerStateDoc, skillId: string): number {
  return state.skills[skillId]?.level ?? 1;
}
