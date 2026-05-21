import type { Bridge } from "typecraft";
import type { UUID } from "typecraft/types";
import type { ZoneDef } from "../registries/schemas";

/**
 * Visual + audio feedback when a player crosses a zone boundary. Owned by
 * ZoneManager.
 *
 * Design: title is intentionally short (tier-colored zone name) so it doesn't
 * cover the action bar HUD. Description flashes once in the subtitle. We
 * skip the title on the very first detection (when previous is null) to
 * avoid spamming a banner on every login.
 */
export class ZoneBanner {
  constructor(private readonly bridge: Bridge) {}

  async show(uuid: UUID, from: ZoneDef | null, to: ZoneDef): Promise<void> {
    // First detection on login: send only a quiet action-bar note, no title.
    if (from === null) {
      await this.bridge.player.sendActionBar({
        uuid,
        text: `${to.color}You are in ${to.name}`,
      });
      return;
    }
    if (from.id === to.id) return;

    const promoting = to.tier > from.tier;
    const titlePrefix = promoting ? "<bold>Entering" : "Returning to";
    await this.bridge.player.sendTitle({
      uuid,
      title: `${to.color}${titlePrefix} ${to.name}`,
      subtitle: to.description,
      fadeInTicks: 5,
      stayTicks: 40,
      fadeOutTicks: 10,
    });
    // A short distinct sound for new tiers, none for going back.
    if (promoting) {
      await this.bridge.player.playSound({
        uuid,
        sound: "BLOCK_AMETHYST_BLOCK_CHIME",
        volume: 0.8,
        pitch: Math.min(1.5, 0.8 + to.tier * 0.1),
      });
    }
  }
}
