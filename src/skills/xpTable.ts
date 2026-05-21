/**
 * RuneScape XP curve. Cumulative XP required to *be* level N is:
 *
 *   xp(1) = 0
 *   xp(n) = floor((1/4) * Σ floor(L + 300 * 2^(L/7))  for L in 1..n-1)
 *
 * Memoized at module load — the table is ~99 entries, trivial.
 */

export const MAX_LEVEL = 99;

const cumulative: number[] = [0]; // cumulative[n] = xp required for level n+1; index 0 is L1

for (let n = 1; n < MAX_LEVEL; n++) {
  let sum = 0;
  for (let L = 1; L <= n; L++) {
    sum += Math.floor(L + 300 * Math.pow(2, L / 7));
  }
  cumulative[n] = Math.floor(sum / 4);
}

/** XP required to be exactly level `level` (1 = 0 XP, 99 = ~13M XP). */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  if (level > MAX_LEVEL) return cumulative[MAX_LEVEL - 1] ?? 0;
  return cumulative[level - 1] ?? 0;
}

/** Given a cumulative XP value, what level does that map to? Linear scan; ≤99 entries. */
export function levelForXp(xp: number): number {
  if (xp <= 0) return 1;
  for (let lvl = MAX_LEVEL; lvl >= 1; lvl--) {
    if (xp >= xpForLevel(lvl)) return lvl;
  }
  return 1;
}

/** Progress to next level as a [0,1) fraction. Returns 1 at max level. */
export function progressToNext(xp: number): number {
  const lvl = levelForXp(xp);
  if (lvl >= MAX_LEVEL) return 1;
  const cur = xpForLevel(lvl);
  const next = xpForLevel(lvl + 1);
  return (xp - cur) / (next - cur);
}
