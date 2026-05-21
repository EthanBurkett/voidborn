/**
 * Schema for the per-player persistent state document in Mongo collection
 * `players`. Indexed by `_id = playerUuid`.
 *
 * This is the *serializable* shape. The runtime PlayerSession wraps this
 * with derived/cached fields (HUD state, dirty flag, etc).
 */
export interface PlayerStateDoc {
  /** Bukkit player UUID. */
  _id: string;
  /** Last known name. Names can change in Mojang, so trust UUIDs. */
  name: string;
  /** Carried (on-person) credits. Subject to death-penalty (-10%). */
  credits: number;
  /** Vault / bank — safe from death penalty. Add via NPC banker later. */
  bankedCredits: number;
  /** Per-skill level + cumulative XP. Skill id → {level, xp}. */
  skills: Record<string, { level: number; xp: number }>;
  /** Total deaths (stat, also gates a few achievements later). */
  deathCount: number;
  /** Total mob kills (stat). */
  killCount: number;
  /** Wall-clock millis since epoch. */
  createdAt: number;
  /** Wall-clock millis since epoch of last quit (or now if connected). */
  lastSeen: number;
  /** PvP opt-in flag. */
  pvpEnabled: boolean;
  /** Wall-clock millis when PvP can next be toggled off (cooldown). */
  pvpToggleAvailableAt: number;
  /** Stash separate from inventory — accessed via NPC banker. */
  vault: { itemId: string; amount: number }[];
  /** True once the starter kit has been delivered (one-time). */
  starterKitGiven: boolean;
}

export function blankPlayerState(uuid: string, name: string): PlayerStateDoc {
  const now = Date.now();
  return {
    _id: uuid,
    name,
    credits: 0,
    bankedCredits: 0,
    skills: {}, // populated lazily on first XP gain in each skill
    deathCount: 0,
    killCount: 0,
    createdAt: now,
    lastSeen: now,
    pvpEnabled: false,
    pvpToggleAvailableAt: 0,
    vault: [],
    starterKitGiven: false,
  };
}
