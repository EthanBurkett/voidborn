import type { PlayerStateDoc } from "./PlayerState";

/**
 * Derived per-player stats. Computed from skill levels (+ equipment, once
 * Phase 8 wires that in). The functions here are PURE and synchronous so
 * combat can call them every hit without RPC overhead.
 *
 * Design goals:
 *   - At L1 in every skill the player is a "regular Minecraft player"
 *     (20 HP, ~1 attack damage, ~4 armor with starter gear).
 *   - At L99 the player is a beefy boy: ~120 HP, big damage, fast swings,
 *     reliable crits.
 *   - Numbers scale linearly so they stay readable.
 *
 * Reference table at hand-picked levels:
 *
 *   Level   maxHp   meleeAtkDmg   atkSpeed   crit%   critDmg
 *      1     20         1.0         1.50      5%      2.00x
 *     25     45         3.5         1.88     12.5%    2.25x
 *     50     70         6.0         2.25     20.0%    2.50x
 *     75     95         8.5         2.63     27.5%    2.75x
 *     99    119        10.9         2.99     34.9%    2.99x
 */

export interface PlayerStats {
  /** Cumulative max HP (Bukkit Attribute.max_health). */
  maxHp: number;
  /** Base melee attack damage before weapon bonus (Bukkit Attribute.attack_damage). */
  attackDamage: number;
  /** Attack-speed attribute. Higher = faster swing. */
  attackSpeed: number;
  /** Armor points (Bukkit Attribute.armor). Currently from skill only. */
  armor: number;
  /** Crit chance 0..1 (used by our damage formula, not Bukkit's). */
  critChance: number;
  /** Multiplier on damage when a crit lands (our formula). */
  critDamage: number;
  /** Movement speed (Bukkit Attribute.movement_speed). 0.1 = vanilla. */
  movementSpeed: number;
}

function levelOf(state: PlayerStateDoc, skillId: string): number {
  return state.skills[skillId]?.level ?? 1;
}

/**
 * Pure computation — call any time the inputs change (level up, equipment
 * swap). StatsManager applies the result via bridge attribute ops.
 */
export function computeStats(state: PlayerStateDoc): PlayerStats {
  const fortitude = levelOf(state, "fortitude");
  const melee = levelOf(state, "melee");
  const marksman = levelOf(state, "marksman");
  const tech = levelOf(state, "tech");
  const bestCombat = Math.max(melee, marksman, tech);

  return {
    // 20 base + 1 per fortitude level → 119 at L99. Beefy.
    maxHp: 20 + (fortitude - 1) * 1.0,
    // 1.0 base + 0.1 per melee level → ~10.8 at L99 (before weapon).
    attackDamage: 1.0 + (melee - 1) * 0.1,
    // 1.5 base + 0.015 per melee level → ~2.99 at L99. Vanilla is 4.0,
    // so this still feels weighty even at endgame.
    attackSpeed: 1.5 + (melee - 1) * 0.015,
    // Skill-based armor floor. Equipment adds on top once Phase 8 lands.
    armor: Math.floor((fortitude - 1) * 0.1),
    // 5% base + 0.3% per best-combat-skill level → ~34.4% at L99.
    critChance: Math.min(0.5, 0.05 + (bestCombat - 1) * 0.003),
    // 2.0x base + 0.01 per combat level → ~2.99x at L99.
    critDamage: 2.0 + (bestCombat - 1) * 0.01,
    // 0.1 vanilla, slight bump per any-combat level. Cap to avoid speed-hack
    // visual glitches.
    movementSpeed: Math.min(0.18, 0.1 + (bestCombat - 1) * 0.0005),
  };
}

/** Human-readable lines for the /skills menu or HUD. */
export function describeStats(stats: PlayerStats): string[] {
  return [
    `<gray>Max HP: <white>${stats.maxHp.toFixed(0)}`,
    `<gray>Attack: <white>${stats.attackDamage.toFixed(1)}<dark_gray> dmg @ <white>${stats.attackSpeed.toFixed(2)}<dark_gray>/sec`,
    `<gray>Armor:  <white>${stats.armor}`,
    `<gray>Crit:   <white>${(stats.critChance * 100).toFixed(1)}%<dark_gray> · <yellow>x${stats.critDamage.toFixed(2)}`,
  ];
}
