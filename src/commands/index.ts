import type { Bridge } from "typecraft";
import { Events, type UUID } from "typecraft/types";
import { log } from "../lib/log";
import type { SessionManager } from "../players/SessionManager";
import { Items, Mobs, Quests, Skills, Zones } from "../registries";

import type { SkillsMenu } from "../ui/SkillsMenu";

interface CommandContext {
  bridge: Bridge;
  uuid: UUID;
  args: string[];
  sessions: SessionManager;
  skillsMenu: SkillsMenu;
}

type CommandHandler = (ctx: CommandContext) => Promise<void> | void;

const handlers: Record<string, CommandHandler> = {};

export function defineCommand(name: string, handler: CommandHandler): void {
  handlers[name] = handler;
}

export async function registerCommands(bridge: Bridge): Promise<void> {
  await bridge.command.register({
    name: "voidborn",
    description: "Voidborn admin/debug: session, flush, pvp.",
    aliases: ["vb"],
  });
  await bridge.command.register({
    name: "pvp",
    description: "Toggle PvP flag for yourself.",
  });
  await bridge.command.register({
    name: "skills",
    description: "Open the skills panel.",
    aliases: ["sk"],
  });
  await bridge.command.register({
    name: "quests",
    description: "List your active quests.",
    aliases: ["q"],
  });
}

export function installDispatch(
  bridge: Bridge,
  sessions: SessionManager,
  skillsMenu: SkillsMenu
): void {
  bridge.on(Events.Command.Execute, async ({ name, args, sender }) => {
    if (sender.type !== "PLAYER") return;
    // Map aliases to their canonical handlers.
    const canonical =
      name === "vb"
        ? "voidborn"
        : name === "sk"
          ? "skills"
          : name === "q"
            ? "quests"
            : name;
    const h = handlers[canonical];
    if (!h) return;
    try {
      await h({ bridge, uuid: sender.uuid, args, sessions, skillsMenu });
    } catch (e) {
      log.error("Cmd", `${name} from ${sender.name} threw`, e);
    }
  });
}

// -------------------- /voidborn --------------------

defineCommand("voidborn", async ({ bridge, uuid, args, sessions }) => {
  const sub = args[0]?.toLowerCase() ?? "stats";
  const session = sessions.get(uuid);
  if (!session) {
    await bridge.player.sendActionBar({
      uuid,
      text: "<red>No active session.</red>",
    });
    return;
  }

  if (sub === "stats") {
    const s = session.state;
    const skills = Object.entries(s.skills)
      .map(([id, v]) => `${id} L${v.level}`)
      .join(" ") || "<gray>(no skills yet)</gray>";
    const zone = session.currentZoneId
      ? Zones.get(session.currentZoneId)
      : null;
    const zoneLine = zone
      ? `${zone.color}${zone.name}</> <gray>(tier ${zone.tier})</gray>`
      : "<gray>(unknown)</gray>";
    await bridge.player.sendMessage({
      uuid,
      text: `<gold>== Voidborn ==</gold>
<gray>Zone:</gray> ${zoneLine}
<gray>Credits:</gray> <white>${s.credits}</white> <gray>(bank: ${s.bankedCredits})</gray>
<gray>Kills:</gray> <white>${s.killCount}</white>  <gray>Deaths:</gray> <white>${s.deathCount}</white>
<gray>PvP:</gray> ${s.pvpEnabled ? "<red>FLAGGED</red>" : "<green>safe</green>"}
<gray>Skills:</gray> ${skills}`,
    });
    return;
  }

  if (sub === "registries") {
    await bridge.player.sendMessage({
      uuid,
      text: `<gold>== Registries ==</gold>
<gray>Skills:</gray> <white>${Skills.size()}</white>
<gray>Items:</gray> <white>${Items.size()}</white>
<gray>Mobs:</gray> <white>${Mobs.size()}</white>
<gray>Zones:</gray> <white>${Zones.size()}</white>`,
    });
    return;
  }

  if (sub === "flush") {
    const n = await sessions.flushDirty();
    await bridge.player.sendActionBar({
      uuid,
      text: `<gray>Flushed <white>${n}</white> sessions to Mongo</gray>`,
    });
    return;
  }

  if (sub === "credits") {
    const amount = Number.parseInt(args[1] ?? "0", 10);
    if (!Number.isFinite(amount)) {
      await bridge.player.sendActionBar({ uuid, text: "<red>Bad amount</red>" });
      return;
    }
    session.addCredits(amount);
    await bridge.player.sendActionBar({
      uuid,
      text: `<gray>Credits ${amount >= 0 ? "+" : ""}${amount} → <white>${session.state.credits}</white></gray>`,
    });
    return;
  }

  await bridge.player.sendActionBar({
    uuid,
    text: "<red>Usage: /voidborn [stats|flush|credits N]</red>",
  });
});

// -------------------- /pvp --------------------

defineCommand("skills", async ({ uuid, skillsMenu }) => {
  await skillsMenu.show(uuid);
});

// -------------------- /quests --------------------

defineCommand("quests", async ({ bridge, uuid, sessions }) => {
  const session = sessions.get(uuid);
  if (!session) return;
  if (session.activeQuests.size === 0) {
    await bridge.player.sendMessage({
      uuid,
      text: "<gray>You have no active quests. Talk to Officer Vance to start one.</gray>",
    });
    return;
  }
  const lines: string[] = ["<gold>== Active Missions ==</gold>"];
  for (const state of session.activeQuests.values()) {
    const quest = Quests.get(state.questId);
    if (!quest) continue;
    lines.push("");
    lines.push(`<yellow>${quest.title}</yellow>`);
    for (const step of quest.steps) {
      const target = step.kind === "talkTo" ? 1 : step.count;
      const progress = state.stepProgress[step.id] ?? 0;
      const tick = progress >= target ? "<green>✔</green>" : "<gray>·</gray>";
      const detail =
        step.description ??
        (step.kind === "mobKill"
          ? `Kill ${step.count}× ${step.mobId}`
          : step.kind === "talkTo"
            ? `Talk to ${step.npcId}`
            : `Collect ${step.count}× ${step.itemId}`);
      lines.push(
        `  ${tick} ${detail} <dark_gray>(${progress}/${target})</dark_gray>`,
      );
    }
  }
  await bridge.player.sendMessage({ uuid, text: lines.join("\n") });
});

defineCommand("pvp", async ({ bridge, uuid, sessions }) => {
  const session = sessions.get(uuid);
  if (!session) return;
  const now = Date.now();
  const ok = session.togglePvp(now);
  if (!ok) {
    const wait = Math.ceil((session.state.pvpToggleAvailableAt - now) / 1000);
    await bridge.player.sendActionBar({
      uuid,
      text: `<red>PvP cooldown:</red> <gray>${wait}s</gray>`,
    });
    return;
  }
  const text = session.state.pvpEnabled
    ? "<red>PvP <bold>ENABLED</bold> — you can hurt and be hurt by flagged players</red>"
    : "<green>PvP disabled</green>";
  await bridge.player.sendActionBar({ uuid, text });
});
