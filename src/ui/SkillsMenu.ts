import type { Bridge } from "typecraft";
import { Events, type Minecraft, type UUID } from "typecraft/types";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Skills } from "../registries";
import { levelForXp, MAX_LEVEL, progressToNext, xpForLevel } from "../skills/xpTable";

const BAR_CELLS = 20;

/**
 * Builds and serves the `/skills` GUI. Owns a Map of menuInstanceId → ownerUuid
 * so we can ignore click events for stale menus we no longer track.
 *
 * The menu re-reads session state at open time — it's not live-updating, but
 * a player can re-open to refresh.
 */
export class SkillsMenu {
  private readonly open = new Map<UUID, UUID>();

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager
  ) {}

  install(): void {
    // Suppress click events on this menu so the chest is read-only.
    this.bridge.on(Events.Gui.Click, async ({ menuInstanceId, uuid }) => {
      const owner = this.open.get(menuInstanceId);
      if (!owner) return;
      if (owner !== uuid) return; // bystander interaction (shouldn't happen, but)
      // No actions yet — skills are display-only. Future: click for detailed
      // breakdown / unlocks. For now we leave the menu open and just no-op.
    });
    this.bridge.on(Events.Gui.Close, ({ menuInstanceId }) => {
      this.open.delete(menuInstanceId);
    });
  }

  async show(playerUuid: UUID): Promise<void> {
    const session = this.sessions.get(playerUuid);
    if (!session) return;

    // Layout: 27-slot chest. Three rows of skills, 3 columns each.
    // Top row    (slots  9..17): combat (melee, marksman, tech, fortitude)
    // Middle row (slots 18..26): gathering (salvage, scavenge, hack)
    // Bottom row (slots  0.. 8): crafting (fabricate, synthesize)
    const slots: Minecraft.Gui.Slot[] = [];
    const buckets: Record<string, number[]> = {
      combat: [10, 11, 12, 13],
      gathering: [19, 20, 21, 22],
      crafting: [1, 2, 3],
    };
    const cursors: Record<string, number> = { combat: 0, gathering: 0, crafting: 0 };

    for (const skill of Skills.list()) {
      const positions = buckets[skill.category];
      if (!positions) continue;
      const idx = cursors[skill.category]++;
      const slot = positions[idx];
      if (slot === undefined) continue;

      const cur = session.state.skills[skill.id] ?? { level: 1, xp: 0 };
      slots.push({
        slot,
        item: {
          material: skill.icon as never,
          amount: Math.max(1, Math.min(64, cur.level)),
          name: `${skill.displayName} <dark_gray>· <gray>L${cur.level}`,
          lore: this.renderLore(skill, cur),
        },
      });
    }

    // Glass-pane filler for empty slots.
    const filled = new Set(slots.map((s) => s.slot));
    for (let i = 0; i < 27; i++) {
      if (!filled.has(i)) {
        slots.push({
          slot: i,
          item: {
            material: "GRAY_STAINED_GLASS_PANE" as never,
            amount: 1,
            name: " ",
          },
        });
      }
    }

    try {
      const { menuInstanceId } = await this.bridge.gui.open({
        uuid: playerUuid,
        title: "<dark_gray>Skills",
        size: 27,
        slots,
      });
      this.open.set(menuInstanceId, playerUuid);
    } catch (e) {
      log.warn("SkillsMenu", `open failed for ${session.name}`, e);
    }
  }

  private renderLore(
    skill: import("../registries/schemas").SkillDef,
    cur: { level: number; xp: number }
  ): string[] {
    const lore: string[] = [skill.description];
    if (cur.level >= MAX_LEVEL) {
      lore.push("");
      lore.push("<gold>★ MAX LEVEL ★");
      lore.push(`<dark_gray>${cur.xp.toLocaleString()} xp`);
      return lore;
    }
    const next = xpForLevel(cur.level + 1);
    const intoLevel = cur.xp - xpForLevel(cur.level);
    const needed = next - xpForLevel(cur.level);
    const frac = progressToNext(cur.xp);
    const filled = Math.round(frac * BAR_CELLS);
    const empty = BAR_CELLS - filled;
    const bar = `<green>${"█".repeat(filled)}<dark_gray>${"█".repeat(empty)}`;

    lore.push("");
    lore.push(bar);
    lore.push(
      `<gray>${intoLevel.toLocaleString()} <dark_gray>/ <gray>${needed.toLocaleString()} <dark_gray>(${Math.floor(
        frac * 100
      )}%)`
    );
    lore.push("");
    lore.push(`<dark_gray>Total: <gray>${cur.xp.toLocaleString()} xp`);
    void levelForXp; // referenced for completeness — actual computation lives in addXp
    return lore;
  }
}
