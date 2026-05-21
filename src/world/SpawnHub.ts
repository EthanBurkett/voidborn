import type { Bridge } from "typecraft";

/**
 * Builds the spawn hub at (0, y, 0) inside the voidborn world.
 *
 * Layout (sea level y=64):
 *   - 31×31 polished-blackstone plaza at y=64 (replaces the flat grass)
 *   - Smooth-quartz ring inset 1 block from the edge (visual border)
 *   - 4 deepslate-bricked pillars at the corners, height 5
 *   - 4 gold-block caps on top of each pillar (visible "marker" beacons)
 *   - A beacon at center on top of an iron-block base, lit by a sky shaft of glass
 *   - 5-block-radius emerald-block "spawn pad" at center for the player's landing
 *
 * Total: ~1500 block changes via fill operations, ~10 RPCs. Runs once.
 */
export async function buildSpawnHub(bridge: Bridge, world: string): Promise<void> {
  const y = 64;
  const r = 15;

  // Clear airspace above the plaza so we don't leave grass tufts blocking.
  await bridge.world.fill({
    from: { world, x: -r, y: y + 1, z: -r },
    to: { world, x: r, y: y + 10, z: r },
    material: "AIR",
  });

  // Plaza floor.
  await bridge.world.fill({
    from: { world, x: -r, y, z: -r },
    to: { world, x: r, y, z: r },
    material: "POLISHED_BLACKSTONE",
  });

  // Inset quartz ring (top row of the plaza, but only the perimeter — fill
  // a slightly smaller solid then re-fill the interior).
  await bridge.world.fill({
    from: { world, x: -r + 1, y, z: -r + 1 },
    to: { world, x: r - 1, y, z: r - 1 },
    material: "SMOOTH_QUARTZ",
  });
  await bridge.world.fill({
    from: { world, x: -r + 2, y, z: -r + 2 },
    to: { world, x: r - 2, y, z: r - 2 },
    material: "POLISHED_BLACKSTONE",
  });

  // Four corner pillars.
  for (const [dx, dz] of [
    [-r, -r],
    [-r, r],
    [r, -r],
    [r, r],
  ] as const) {
    await bridge.world.fill({
      from: { world, x: dx, y: y + 1, z: dz },
      to: { world, x: dx, y: y + 5, z: dz },
      material: "DEEPSLATE_BRICKS",
    });
    await bridge.world.setBlock({
      location: { world, x: dx, y: y + 6, z: dz },
      material: "GOLD_BLOCK",
    });
  }

  // Central spawn pad (emerald accent).
  await bridge.world.fill({
    from: { world, x: -2, y, z: -2 },
    to: { world, x: 2, y, z: 2 },
    material: "EMERALD_BLOCK",
  });

  // Beacon column.
  await bridge.world.fill({
    from: { world, x: -1, y, z: -1 },
    to: { world, x: 1, y, z: 1 },
    material: "IRON_BLOCK",
  });
  await bridge.world.setBlock({
    location: { world, x: 0, y: y + 1, z: 0 },
    material: "BEACON",
  });
  // Beacons need a clear column of transparent blocks above to project — fill
  // glass straight up so the beam shows.
  await bridge.world.fill({
    from: { world, x: 0, y: y + 2, z: 0 },
    to: { world, x: 0, y: y + 64, z: 0 },
    material: "GLASS",
  });
}
