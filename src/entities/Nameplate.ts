import type { Bridge } from "typecraft";
import { TextDisplay } from "typecraft/classes/TextDisplay";
import type { UUID } from "typecraft/types";
import { log } from "../lib/log";
import type { MobDef } from "../registries/schemas";

const BAR_CELLS = 10;
const HP_FILLED = "█";
const HP_EMPTY = "█";

/**
 * Renders the multi-line MiniMessage string for a mob's floating nameplate:
 *
 *   <gray>Scrap Drone  <dark_gray>[<gray>Lv.3<dark_gray>]
 *   <green>███████<dark_gray>███  18/24
 *
 * Bar fill color shifts red→yellow→green based on HP fraction.
 */
export function renderNameplate(def: MobDef, currentHp: number): string {
  const max = def.maxHealth;
  const frac = Math.max(0, Math.min(1, currentHp / max));
  const filled = Math.round(frac * BAR_CELLS);
  const empty = BAR_CELLS - filled;
  const barColor =
    frac > 0.66 ? "<green>" : frac > 0.33 ? "<yellow>" : "<red>";

  const line1 = `${def.displayName} <dark_gray>[<gray>Lv.${def.level}<dark_gray>]`;
  const line2 = `${barColor}${HP_FILLED.repeat(filled)}<dark_gray>${HP_EMPTY.repeat(empty)} <white>${Math.ceil(currentHp)}<gray>/${max}`;
  return `${line1}\n${line2}`;
}

/**
 * Spawns a TextDisplay nameplate above `mobUuid` and mounts it as a passenger
 * so it tracks the mob's position automatically. Returns the display uuid (or
 * null on failure — we don't want nameplate failures to break spawn).
 */
export async function createNameplate(
  bridge: Bridge,
  mobUuid: UUID,
  mobLocation: { world: string; x: number; y: number; z: number },
  def: MobDef,
  initialHp: number
): Promise<UUID | null> {
  try {
    const display = await TextDisplay.create(bridge, {
      // Spawn at mob's foot; the translation lifts the text above the head.
      // Passenger mount keeps it locked to the mob from there on.
      location: { ...mobLocation },
      text: renderNameplate(def, initialHp),
      billboard: "CENTER",
      viewRange: 32,
      shadowed: true,
      seeThrough: false,
      scale: 0.7,
      translation: { x: 0, y: 1.2, z: 0 },
      // Subtle backdrop so the text reads against any biome.
      backgroundColor: 0x40_00_00_00,
    });
    const { ok } = await bridge.entity.addPassenger({
      carrier: mobUuid,
      passenger: display.uuid,
    });
    if (!ok) {
      log.warn("Nameplate", `addPassenger refused on ${def.id}; removing display`);
      await display.remove().catch(() => undefined);
      return null;
    }
    return display.uuid;
  } catch (e) {
    log.warn("Nameplate", `create failed for ${def.id}`, e);
    return null;
  }
}

export async function updateNameplate(
  bridge: Bridge,
  displayUuid: UUID,
  def: MobDef,
  currentHp: number
): Promise<void> {
  try {
    await bridge.display.update({
      uuid: displayUuid,
      text: renderNameplate(def, currentHp),
    });
  } catch {
    // Display likely got cleaned up; ignore.
  }
}

export async function removeNameplate(
  bridge: Bridge,
  displayUuid: UUID
): Promise<void> {
  try {
    await bridge.display.remove({ uuid: displayUuid });
  } catch {
    // Already gone.
  }
}
