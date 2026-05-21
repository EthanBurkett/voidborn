import type { Bridge } from "typecraft";
import { Events } from "typecraft/types";

/**
 * Global block-break protection. Every Block.Break event in the voidborn
 * world is cancelled — players can't reshape the terrain.
 *
 * Phase 8 (gathering / mining) will introduce "node" blocks tagged with a
 * voidborn PDC that bypass this cancellation, granting Salvage / Scavenge
 * XP and a drop instead. Until then, the world is read-only.
 *
 * Block.Place is implicitly handled too: even if a player has a placeable
 * item, the block.break cancel prevents them from removing what they place
 * — but for cleanliness we also reject Block.Place outright.
 */
export class BlockProtection {
  constructor(private readonly bridge: Bridge) {}

  install(): void {
    this.bridge.on(
      Events.Block.Break,
      ({ location }) => {
        // Only protect the voidborn world. If a player somehow ends up in
        // another world (admin /world commands), let them mine there.
        if (location.world !== "voidborn") return;
        return { cancel: true };
      },
      { cancellable: true, deadlineMs: 30 }
    );

    this.bridge.on(
      Events.Block.Place,
      ({ location }) => {
        if (location.world !== "voidborn") return;
        return { cancel: true };
      },
      { cancellable: true, deadlineMs: 30 }
    );
  }
}
