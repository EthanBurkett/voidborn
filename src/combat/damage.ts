import type { MobDef } from "../registries/schemas";
import type { PlayerStats } from "../players/PlayerStats";

/**
 * Pure damage calculation. Independent of bridge / state so unit-testable.
 *
 *   (playerAtkDmg + weaponBonus) * critMul - mobDefense, with jitter.
 *
 * Crit chance + multiplier come from the player's derived PlayerStats, not
 * the skill level directly — that way equipment / buffs that boost crit
 * later just flow through.
 */

export interface DamageInputs {
  stats: PlayerStats;
  /** Bonus from weapon's `damage` stat. 0 for unarmed. */
  weaponBonus: number;
  mobDefense: number;
  /** RNG hooks for tests. Defaults to Math.random. */
  rng?: () => number;
}

export interface DamageResult {
  damage: number;
  crit: boolean;
}

export function rollDamage(inputs: DamageInputs): DamageResult {
  const rng = inputs.rng ?? Math.random;

  const isCrit = rng() < inputs.stats.critChance;
  const critMul = isCrit ? inputs.stats.critDamage : 1;

  const offense = inputs.stats.attackDamage + inputs.weaponBonus;
  const raw = offense * critMul - inputs.mobDefense;

  const jitter = 0.85 + rng() * 0.3; // 0.85..1.15
  const damage = Math.max(1, Math.round(raw * jitter));

  return { damage, crit: isCrit };
}

/** Mob-on-player damage uses a different (simpler) formula. */
export function rollMobDamage(
  mob: MobDef,
  playerArmor: number,
  rng?: () => number
): number {
  const r = rng ?? Math.random;
  const jitter = 0.85 + r() * 0.3;
  // Armor reduction: each point cuts ~4% of incoming damage, capped at 80%.
  const reduction = Math.min(0.8, playerArmor * 0.04);
  return Math.max(1, Math.round(mob.baseAttack * (1 - reduction) * jitter));
}
