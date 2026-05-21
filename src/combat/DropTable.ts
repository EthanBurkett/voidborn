import type { MobDef } from "../registries/schemas";

export interface RolledDrop {
  itemId: string;
  amount: number;
}

export interface DropRollResult {
  credits: number;
  items: RolledDrop[];
}

/**
 * Rolls a mob's loot table once. Pure; takes an rng for testability.
 *
 * - Credits: uniform int in [min, max].
 * - Items: each row rolled independently against its `chance`; on success,
 *   amount is uniform int in [min, max].
 */
export function rollDrops(mob: MobDef, rng: () => number = Math.random): DropRollResult {
  const credits =
    mob.creditDrop.min +
    Math.floor(rng() * (mob.creditDrop.max - mob.creditDrop.min + 1));

  const items: RolledDrop[] = [];
  for (const row of mob.drops) {
    if (rng() <= row.chance) {
      const amount = row.min + Math.floor(rng() * (row.max - row.min + 1));
      items.push({ itemId: row.itemId, amount });
    }
  }
  return { credits, items };
}
