import type { Bridge } from "typecraft";
import type { Minecraft, UUID } from "typecraft/types";
import { Skills } from "../registries";

/**
 * Plays the level-up celebration: bigger title, firework-burst particles
 * around the player, and a level-up jingle. Pure side-effect, no state.
 */
export async function playLevelUpFx(
  bridge: Bridge,
  uuid: UUID,
  location: Minecraft.Location | null,
  skillId: string,
  fromLevel: number,
  toLevel: number
): Promise<void> {
  const skill = Skills.get(skillId);
  const skillLabel = skill?.displayName ?? skillId;

  // Title — bigger and longer for milestone levels (10, 25, 50, 75, 99).
  const milestone = [10, 25, 50, 75, 99].includes(toLevel);
  await bridge.player
    .sendTitle({
      uuid,
      title: milestone ? "<gold><bold>★ MILESTONE ★" : "<gold><bold>LEVEL UP",
      subtitle: `${skillLabel} <gray>L${fromLevel} → <yellow>L${toLevel}`,
      fadeInTicks: 5,
      stayTicks: milestone ? 80 : 40,
      fadeOutTicks: 15,
    })
    .catch(() => undefined);

  // Sound — louder for milestones.
  await bridge.player
    .playSound({
      uuid,
      sound: "ENTITY_PLAYER_LEVELUP",
      volume: milestone ? 1.5 : 1.0,
      pitch: 1.0,
    })
    .catch(() => undefined);

  // Particle burst at the player's feet. Two layers for visual weight.
  if (location) {
    await Promise.allSettled([
      bridge.world.spawnParticle({
        location,
        particle: "TOTEM_OF_UNDYING",
        count: 40,
        offsetX: 0.6,
        offsetY: 1.2,
        offsetZ: 0.6,
        speed: 0.2,
      }),
      bridge.world.spawnParticle({
        location: { ...location, y: location.y + 1 },
        particle: "FIREWORK",
        count: 30,
        offsetX: 0.4,
        offsetY: 0.6,
        offsetZ: 0.4,
        speed: 0.1,
      }),
    ]);
  }
}
