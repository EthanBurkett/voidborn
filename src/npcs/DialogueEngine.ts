import type { Bridge } from "typecraft";
import { Events, type Minecraft, type UUID } from "typecraft/types";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Dialogues, Npcs } from "../registries";
import type { DialogueChoice, DialogueNode } from "../registries/schemas";
import type { NpcSpawner } from "./NpcSpawner";

/** A dialog action handler — invoked when a choice has `goto: action:<key>[:<arg>]`. */
export type DialogueAction = (
  ctx: DialogueActionContext
) => Promise<DialogueActionResult> | DialogueActionResult;

export interface DialogueActionContext {
  bridge: Bridge;
  playerUuid: UUID;
  /** The remaining `:` segments after the action key. Free-form per action. */
  args: string[];
  /** Closes the menu by default; override if the action wants to advance. */
  defaultGoto: "$end";
}

export interface DialogueActionResult {
  /** Where the dialogue should go next, or null to close. */
  goto: string | null;
  /** Optional chat-style flash on the action bar after the action. */
  toast?: string;
}

interface OpenDialogue {
  npcId: string;
  currentNodeId: string;
  menuInstanceId: UUID;
}

/**
 * Per-player dialogue state machine. Holds the active node, renders to a
 * chest GUI, and routes choice clicks back through the registered action
 * handlers.
 */
export class DialogueEngine {
  private readonly open = new Map<UUID, OpenDialogue>();
  private readonly actions = new Map<string, DialogueAction>();

  constructor(
    private readonly bridge: Bridge,
    private readonly sessions: SessionManager,
    private readonly spawner: NpcSpawner
  ) {}

  install(): void {
    // Right-click on entity → check if it's an NPC → open dialog.
    this.bridge.on(
      Events.Player.InteractEntity,
      ({ player, entityUuid }) => {
        const npcId = this.spawner.npcIdForEntity(entityUuid);
        if (!npcId) return; // not one of ours, let vanilla handle
        // Open the dialog asynchronously; return cancel immediately so
        // Bukkit doesn't open the villager trade UI.
        void this.start(player.uuid, npcId).catch((e) =>
          log.warn("Dialogue", `start failed for ${npcId}`, e)
        );
        return { cancel: true };
      },
      { cancellable: true, deadlineMs: 30 }
    );

    // Click in our chest GUI → resolve choice.
    this.bridge.on(Events.Gui.Click, async ({ menuInstanceId, uuid, slot }) => {
      const dialog = this.open.get(uuid);
      if (!dialog || dialog.menuInstanceId !== menuInstanceId) return;
      const tree = Dialogues.get(dialog.npcId);
      if (!tree) return;
      const node = tree.nodes[dialog.currentNodeId];
      if (!node) return;
      // Choice slots start at slot 18 (bottom-row); slot - 18 = choice index.
      const choiceIdx = slot - 18;
      const choice = node.choices[choiceIdx];
      if (!choice) return;
      await this.advance(uuid, choice).catch((e) =>
        log.warn("Dialogue", `advance failed`, e)
      );
    });

    // Player closed the chest manually → drop tracking.
    this.bridge.on(Events.Gui.Close, ({ menuInstanceId, uuid }) => {
      const dialog = this.open.get(uuid);
      if (dialog && dialog.menuInstanceId === menuInstanceId) {
        this.open.delete(uuid);
      }
    });
  }

  /** Register an action handler. Keys are case-insensitive. */
  registerAction(key: string, handler: DialogueAction): void {
    this.actions.set(key.toLowerCase(), handler);
  }

  /**
   * Begin a conversation with the given NPC. If the player already had a
   * dialog open, the prior menu is closed silently and we start fresh.
   */
  private async start(playerUuid: UUID, npcId: string): Promise<void> {
    const npc = Npcs.get(npcId);
    const tree = Dialogues.get(npcId);
    if (!npc || !tree) {
      log.warn("Dialogue", `npc '${npcId}' has no dialog tree`);
      return;
    }
    const startNode = tree.nodes[npc.startNode];
    if (!startNode) {
      log.warn("Dialogue", `npc '${npcId}' startNode missing`);
      return;
    }
    await this.render(playerUuid, npcId, npc.startNode, startNode, npc.displayName);
  }

  private async advance(playerUuid: UUID, choice: DialogueChoice): Promise<void> {
    const dialog = this.open.get(playerUuid);
    if (!dialog) return;
    const tree = Dialogues.get(dialog.npcId);
    if (!tree) return;

    // Resolve the goto target.
    let nextNodeId: string | null = null;
    if (choice.goto === "$end") {
      nextNodeId = null;
    } else if (choice.goto.startsWith("action:")) {
      const parts = choice.goto.slice("action:".length).split(":");
      const key = parts[0]?.toLowerCase();
      const args = parts.slice(1);
      const handler = key ? this.actions.get(key) : null;
      if (!handler) {
        log.warn("Dialogue", `no handler for action '${key}'`);
        nextNodeId = null;
      } else {
        try {
          const result = await handler({
            bridge: this.bridge,
            playerUuid,
            args,
            defaultGoto: "$end",
          });
          if (result.toast) {
            await this.bridge.player
              .sendActionBar({ uuid: playerUuid, text: result.toast })
              .catch(() => undefined);
          }
          nextNodeId = result.goto;
        } catch (e) {
          log.warn("Dialogue", `action '${key}' threw`, e);
          nextNodeId = null;
        }
      }
    } else {
      nextNodeId = choice.goto;
    }

    if (!nextNodeId) {
      await this.close(playerUuid);
      return;
    }
    const node = tree.nodes[nextNodeId];
    if (!node) {
      log.warn("Dialogue", `${dialog.npcId}: missing node '${nextNodeId}'`);
      await this.close(playerUuid);
      return;
    }
    const npc = Npcs.require(dialog.npcId);
    await this.render(playerUuid, dialog.npcId, nextNodeId, node, npc.displayName);
  }

  private async close(playerUuid: UUID): Promise<void> {
    const dialog = this.open.get(playerUuid);
    if (!dialog) return;
    this.open.delete(playerUuid);
    await this.bridge.gui
      .close({ menuInstanceId: dialog.menuInstanceId, uuid: playerUuid })
      .catch(() => undefined);
  }

  private async render(
    playerUuid: UUID,
    npcId: string,
    nodeId: string,
    node: DialogueNode,
    speakerName: string
  ): Promise<void> {
    // Slot layout: 27-slot chest
    //   slot 4  — speaker icon (top center), lore = dialog text
    //   slot 18..18+N — choice rows (bottom row left-to-right)
    const slots: Minecraft.Gui.Slot[] = [
      {
        slot: 4,
        item: {
          material: "PAPER" as never,
          amount: 1,
          name: speakerName,
          lore: node.text,
        },
      },
    ];
    const choiceIcons: Array<Minecraft.Item["material"]> = [
      "LIME_DYE",
      "YELLOW_DYE",
      "LIGHT_BLUE_DYE",
      "PURPLE_DYE",
      "ORANGE_DYE",
      "RED_DYE",
    ];
    node.choices.forEach((choice, i) => {
      const icon = choiceIcons[i] ?? "WHITE_DYE";
      slots.push({
        slot: 18 + i,
        item: {
          material: icon as never,
          amount: 1,
          name: choice.label,
          lore: ["<dark_gray>Click to choose"],
        },
      });
    });
    // Fill empty slots with gray-glass-pane filler so the menu looks
    // intentional rather than half-empty.
    const used = new Set(slots.map((s) => s.slot));
    for (let i = 0; i < 27; i++) {
      if (!used.has(i)) {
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

    // Close any prior dialog before opening a fresh one to avoid orphan state.
    const prior = this.open.get(playerUuid);
    if (prior) {
      await this.bridge.gui
        .close({ menuInstanceId: prior.menuInstanceId, uuid: playerUuid })
        .catch(() => undefined);
      this.open.delete(playerUuid);
    }
    const npc = Npcs.require(npcId);
    const { menuInstanceId } = await this.bridge.gui.open({
      uuid: playerUuid,
      title: npc.displayName,
      size: 27,
      slots,
    });
    this.open.set(playerUuid, { npcId, currentNodeId: nodeId, menuInstanceId });
  }
}
