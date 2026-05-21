import type { Minecraft } from "typecraft/types";

/** Horizontal distance from origin. */
export function distFromOrigin(loc: Pick<Minecraft.Location, "x" | "z">): number {
  return Math.hypot(loc.x, loc.z);
}

/** Horizontal distance between two locations. Same-world is assumed; callers check. */
export function horizontalDist(
  a: Pick<Minecraft.Location, "x" | "z">,
  b: Pick<Minecraft.Location, "x" | "z">
): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Chunk coordinate of a block-level x/z (floor div 16). */
export function chunkCoord(x: number, z: number): [number, number] {
  return [Math.floor(x / 16), Math.floor(z / 16)];
}
