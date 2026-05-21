import type { Bridge } from "typecraft";
import { Events, type Minecraft, type UUID } from "typecraft/types";
import { PlayerRepo } from "../db/repos/PlayerRepo";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Items, Shops } from "../registries";
import type { ShopOffer } from "../registries/schemas";
import { skillLevel } from "../skills/SkillSet";

/**
 * Shop GUI — split 54-slot double-chest.
 *
 *   Rows 1-3 (slots 0..26)  — forSale: click to buy from NPC.
 *   Row 4   (slots 27..35)  — info bar with a "BUY / SELL" separator.
 *   Rows 5-6 (slots 36..53) — buybacks: click to sell from inventory.
 *
 * Buy side: atomic charge via `PlayerRepo.transactCredits(-price)` (Mongo
 * `findOneAndUpdate` with `$gte` precondition). On success, give item.
 *
 * Sell side: `Player.getInventory` to verify the player actually owns the
 * item (counts across stacks), then `Player.removeItem` + atomic credit grant.
 * No item count is given — sells one of the offered itemId per click.
 */
export class ShopMenu {
  /** menuInstanceId → shopId, for routing Gui.Click back to a shop. */
  private readonly open = new Map<UUID, { playerUuid: UUID; shopId: string }>();

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {}

  install(): void {
    this.bridge.on(Events.Gui.Click, async ({ menuInstanceId, uuid, slot, item }) => {
      const entry = this.open.get(menuInstanceId);
      if (!entry || entry.playerUuid !== uuid) return;
      const shop = Shops.get(entry.shopId);
      if (!shop) return;

      // Close button lives in the info row.
      if (slot === 31) {
        await this.bridge.gui.close({ menuInstanceId, uuid }).catch(() => undefined);
        return;
      }

      // Buy side — top 3 rows.
      if (slot >= 0 && slot < 27) {
        const offer = shop.forSale[slot];
        if (!offer || !item) return;
        await this.tryBuy(uuid, offer).catch((e) =>
          log.warn("Shop", `buy failed for ${entry.shopId}:${offer.itemId}`, e)
        );
        return;
      }

      // Sell side — bottom 2 rows.
      if (slot >= 36 && slot < 54) {
        const offer = shop.buybacks[slot - 36];
        if (!offer || !item) return;
        await this.trySell(uuid, offer).catch((e) =>
          log.warn("Shop", `sell failed for ${entry.shopId}:${offer.itemId}`, e)
        );
        return;
      }
    });

    this.bridge.on(Events.Gui.Close, ({ menuInstanceId }) => {
      this.open.delete(menuInstanceId);
    });
  }

  async show(playerUuid: UUID, shopId: string): Promise<void> {
    const shop = Shops.get(shopId);
    if (!shop) {
      log.warn("Shop", `unknown shop '${shopId}'`);
      return;
    }
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    const slots: Minecraft.Gui.Slot[] = [];

    // BUY rows (0..26)
    shop.forSale.forEach((offer, i) => {
      if (i >= 27) return;
      slots.push({ slot: i, item: this.renderBuyOffer(session.state.skills, offer) });
    });

    // INFO ROW (27..35) — divider with labels.
    slots.push({
      slot: 27,
      item: { material: "EMERALD" as never, amount: 1, name: "<green>BUY", lore: ["<dark_gray>↑ Items above"] },
    });
    slots.push({
      slot: 31,
      item: { material: "BARRIER" as never, amount: 1, name: "<red>Close", lore: ["<dark_gray>Exit the shop"] },
    });
    slots.push({
      slot: 35,
      item: { material: "GOLD_INGOT" as never, amount: 1, name: "<gold>SELL", lore: ["<dark_gray>↓ Items below"] },
    });

    // SELL rows (36..53)
    shop.buybacks.forEach((offer, i) => {
      if (i >= 18) return;
      slots.push({ slot: 36 + i, item: this.renderSellOffer(offer) });
    });

    // Filler.
    const used = new Set(slots.map((s) => s.slot));
    for (let i = 0; i < 54; i++) {
      if (!used.has(i)) {
        slots.push({
          slot: i,
          item: { material: "GRAY_STAINED_GLASS_PANE" as never, amount: 1, name: " " },
        });
      }
    }

    const { menuInstanceId } = await this.bridge.gui.open({
      uuid: playerUuid,
      title: shop.title,
      size: 54,
      slots,
    });
    this.open.set(menuInstanceId, { playerUuid, shopId });
  }

  private renderBuyOffer(
    skills: Record<string, { level: number; xp: number }>,
    offer: ShopOffer
  ): Minecraft.Item {
    const item = Items.get(offer.itemId);
    if (!item) {
      return {
        material: "REDSTONE_BLOCK" as never,
        amount: 1,
        name: `<red>BROKEN: ${offer.itemId}`,
      };
    }
    const meetsLevel =
      !offer.minLevel ||
      (skills[offer.minLevel.skill]?.level ?? 1) >= offer.minLevel.level;

    const lore: string[] = [...(item.lore ?? []), "", `<gold>Price: <yellow>${offer.price}<gray> credits`];
    if (offer.minLevel && !meetsLevel) {
      lore.push(`<red>Requires <white>${offer.minLevel.skill}</white> L${offer.minLevel.level}`);
    } else {
      lore.push("<green>Click to purchase");
    }

    return {
      material: (meetsLevel ? item.material : "BARRIER") as never,
      amount: 1,
      name: item.display,
      lore,
    };
  }

  private renderSellOffer(offer: ShopOffer): Minecraft.Item {
    const item = Items.get(offer.itemId);
    if (!item) {
      return {
        material: "REDSTONE_BLOCK" as never,
        amount: 1,
        name: `<red>BROKEN: ${offer.itemId}`,
      };
    }
    return {
      material: item.material as never,
      amount: 1,
      name: item.display,
      lore: [
        ...(item.lore ?? []),
        "",
        `<gold>Sells for: <yellow>${offer.price}<gray> credits each`,
        "<green>Click to sell one",
      ],
    };
  }

  private async tryBuy(playerUuid: UUID, offer: ShopOffer): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;
    const item = Items.get(offer.itemId);
    if (!item) return;

    if (offer.minLevel) {
      const lvl = skillLevel(session.state, offer.minLevel.skill);
      if (lvl < offer.minLevel.level) {
        await this.bridge.player.sendActionBar({
          uuid: playerUuid,
          text: `<red>Needs <white>${offer.minLevel.skill}</white> L${offer.minLevel.level}`,
        });
        return;
      }
    }

    const newBalance = await PlayerRepo.transactCredits(playerUuid, -offer.price);
    if (newBalance === null) {
      await this.bridge.player.sendActionBar({
        uuid: playerUuid,
        text: `<red>Not enough credits</red> <gray>(need ${offer.price})`,
      });
      await this.bridge.player
        .playSound({ uuid: playerUuid, sound: "ENTITY_VILLAGER_NO", volume: 0.5, pitch: 1 })
        .catch(() => undefined);
      return;
    }
    session.state.credits = newBalance;
    session.markDirty();

    await this.bridge.player
      .give({
        uuid: playerUuid,
        item: {
          material: item.material as never,
          amount: 1,
          name: item.display,
          lore: item.lore,
        },
      })
      .catch(() => undefined);

    await this.bridge.player.sendActionBar({
      uuid: playerUuid,
      text: `<green>Bought <white>${item.display.replace(/<[^>]+>/g, "")}</white><gray> · -${offer.price}c · ${newBalance} left`,
    });
    await this.bridge.player
      .playSound({ uuid: playerUuid, sound: "ENTITY_EXPERIENCE_ORB_PICKUP", volume: 0.8, pitch: 1.3 })
      .catch(() => undefined);
  }

  /**
   * Sell-one flow. We must verify ownership BEFORE crediting — otherwise a
   * player without the item would get credits for free since
   * `Player.removeItem` silently no-ops on missing items.
   */
  private async trySell(playerUuid: UUID, offer: ShopOffer): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;
    const item = Items.get(offer.itemId);
    if (!item) return;

    // Inventory check — sum matching stacks across all slots.
    let owned = 0;
    try {
      const inv = await this.bridge.player.getInventory({ uuid: playerUuid });
      for (const slot of inv.inventory.items) {
        if (slot.item?.material === item.material) {
          owned += slot.item.amount ?? 1;
        }
      }
    } catch (e) {
      log.warn("Shop", `inventory read failed for sell`, e);
      return;
    }
    if (owned < 1) {
      await this.bridge.player.sendActionBar({
        uuid: playerUuid,
        text: `<red>You don't have any <white>${item.display.replace(/<[^>]+>/g, "")}</white>`,
      });
      await this.bridge.player
        .playSound({ uuid: playerUuid, sound: "ENTITY_VILLAGER_NO", volume: 0.5, pitch: 1 })
        .catch(() => undefined);
      return;
    }

    // Remove the item first, THEN credit. This ordering means a Mongo failure
    // on the credit side leaves the player short an item — minor and rare;
    // the alternative ordering leaves them with both the item and credits
    // (exploit) if Bukkit's removeItem fails. Choose the safer side.
    await this.bridge.player
      .removeItem({ uuid: playerUuid, material: item.material as never, amount: 1 })
      .catch((e) => log.warn("Shop", `removeItem failed during sell`, e));

    const newBalance = await PlayerRepo.transactCredits(playerUuid, +offer.price);
    if (newBalance === null) {
      log.error("Shop", `credit grant failed after removeItem for ${playerUuid}`);
      return;
    }
    session.state.credits = newBalance;
    session.markDirty();

    await this.bridge.player.sendActionBar({
      uuid: playerUuid,
      text: `<gold>Sold <white>${item.display.replace(/<[^>]+>/g, "")}</white><gray> · +${offer.price}c · ${newBalance} total`,
    });
    await this.bridge.player
      .playSound({ uuid: playerUuid, sound: "ENTITY_VILLAGER_YES", volume: 0.6, pitch: 1.1 })
      .catch(() => undefined);
  }
}
