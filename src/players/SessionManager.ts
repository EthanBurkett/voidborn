import type { Bridge } from "typecraft";
import { Events, type UUID } from "typecraft/types";
import { CONST } from "../config";
import { PlayerRepo } from "../db/repos/PlayerRepo";
import { QuestRepo } from "../db/repos/QuestRepo";
import { log } from "../lib/log";
import { Items } from "../registries";
import { PlayerSession } from "./PlayerSession";

/**
 * One-time gift on first join. Tunable; keep the list small and standalone
 * (no level-gated weapons here — that's what the shop is for).
 */
const STARTER_KIT: Array<{ itemId: string; amount: number }> = [
  { itemId: "salvage_pick", amount: 1 },
  { itemId: "scrap_dagger", amount: 1 },
  { itemId: "stim_pack", amount: 3 },
];

/**
 * Owns the live set of per-player sessions. Hooks Player.Join/Quit and routes
 * load/save round-trips through PlayerRepo.
 *
 * The tick orchestrator drives the periodic Mongo flush by calling
 * `flushDirty()` — keeps persistence cadence in one place.
 */
export class SessionManager {
  private readonly sessions = new Map<UUID, PlayerSession>();

  constructor(private readonly bridge: Bridge) {}

  install(): void {
    this.bridge.on(Events.Player.Join, async ({ player }) => {
      try {
        const doc = await PlayerRepo.loadOrCreate(player.uuid, player.name);
        doc.lastSeen = Date.now();
        const session = new PlayerSession(player.uuid, doc);
        // The hydrated Player carries a location snapshot (Player.get RPC ran
        // during factory hydration). Seed the cached location from it so
        // ZoneManager has something to work with on tick 0.
        if (player.location) session.lastLocation = player.location;
        // Hydrate active quests into the session cache (hot-path read).
        const activeQuests = await QuestRepo.getActiveFor(player.uuid).catch(() => []);
        for (const q of activeQuests) session.activeQuests.set(q.questId, q);
        session.markDirty();
        this.sessions.set(player.uuid, session);
        log.info(
          "Session",
          `+${player.name} (credits=${doc.credits}, deaths=${doc.deathCount}, quests=${activeQuests.length})`,
        );

        // Force everyone into the voidborn world. Players spawning into
        // vanilla worlds (because their bed spawn or last-logout was there)
        // get tp'd to our hub. Fire-and-forget so we don't block the join.
        if (!player.location || player.location.world !== CONST.worldName) {
          void this.bridge.player
            .teleport({
              uuid: player.uuid,
              location: {
                world: CONST.worldName,
                x: CONST.spawn.x,
                y: CONST.spawn.y,
                z: CONST.spawn.z,
              },
            })
            .then(() => {
              session.lastLocation = {
                world: CONST.worldName,
                x: CONST.spawn.x,
                y: CONST.spawn.y,
                z: CONST.spawn.z,
              };
              log.info("Session", `→ ${player.name} teleported to voidborn hub`);
            })
            .catch((e) =>
              log.warn("Session", `teleport-on-join failed for ${player.name}`, e)
            );
        }

        // Starter kit on first join. Guard by the persistent
        // `starterKitGiven` flag so re-joining doesn't refill the kit.
        if (!doc.starterKitGiven) {
          void this.giveStarterKit(player.uuid, session, player.name).catch((e) =>
            log.warn("Session", `starter kit failed for ${player.name}`, e),
          );
        }
      } catch (e) {
        log.error("Session", `failed to load ${player.name}`, e);
      }
    });

    // On respawn: ensure the player lands in voidborn. Bukkit's PlayerRespawnEvent
    // fires after we've technically respawned, so this is a corrective tp.
    this.bridge.on(Events.Player.Respawn, ({ player, location }) => {
      if (location.world === CONST.worldName) return;
      void this.bridge.player
        .teleport({
          uuid: player.uuid,
          location: {
            world: CONST.worldName,
            x: CONST.spawn.x,
            y: CONST.spawn.y,
            z: CONST.spawn.z,
          },
        })
        .catch(() => undefined);
    });

    // Cache location updates from event traffic — saves an RPC per ZoneManager
    // tick. Move fires on chunk crossings; Respawn fires post-death.
    this.bridge.on(Events.Player.Move, ({ player, to }) => {
      const session = this.sessions.get(player.uuid);
      if (session) session.lastLocation = to;
    });
    this.bridge.on(Events.Player.Respawn, ({ player, location }) => {
      const session = this.sessions.get(player.uuid);
      if (session) session.lastLocation = location;
    });

    this.bridge.on(Events.Player.Quit, async ({ player }) => {
      const session = this.sessions.get(player.uuid);
      if (!session) return;
      session.state.lastSeen = Date.now();
      session.markDirty();
      try {
        await PlayerRepo.flushMany([session.state]);
      } catch (e) {
        log.error("Session", `flush-on-quit failed for ${player.name}`, e);
      }
      this.sessions.delete(player.uuid);
      log.info("Session", `-${player.name}`);
    });
  }

  get(uuid: UUID): PlayerSession | undefined {
    return this.sessions.get(uuid);
  }

  all(): PlayerSession[] {
    return [...this.sessions.values()];
  }

  count(): number {
    return this.sessions.size;
  }

  /**
   * Deliver the one-time starter kit. Walks the STARTER_KIT list, looks up
   * each item in the registry, gives it via `bridge.player.give`. Sets the
   * persistent flag so the kit isn't re-issued. Sends a welcome title.
   *
   * Defers the actual give by a short delay so the player has finished the
   * teleport-to-hub flow before items land in their inventory.
   */
  private async giveStarterKit(
    uuid: UUID,
    session: PlayerSession,
    name: string
  ): Promise<void> {
    // Mark first so concurrent join handlers can't double-grant.
    session.state.starterKitGiven = true;
    session.markDirty();

    // Wait a beat for the teleport-to-hub to land. The Player.give op
    // delivers regardless of world, but visually it's nicer if items appear
    // after the player has spawned where they'll actually be.
    await new Promise((r) => setTimeout(r, 750));

    for (const entry of STARTER_KIT) {
      const item = Items.get(entry.itemId);
      if (!item) {
        log.warn("Session", `starter kit item '${entry.itemId}' not in registry`);
        continue;
      }
      await this.bridge.player
        .give({
          uuid,
          item: {
            material: item.material as never,
            amount: entry.amount,
            name: item.display,
            lore: item.lore,
          },
        })
        .catch((e) => log.warn("Session", `give failed for ${entry.itemId}`, e));
    }

    await this.bridge.player
      .sendTitle({
        uuid,
        title: "<gold><bold>VOIDBORN",
        subtitle: "<gray>Welcome, scavenger. Your kit is in your inventory.",
        fadeInTicks: 10,
        stayTicks: 80,
        fadeOutTicks: 15,
      })
      .catch(() => undefined);
    await this.bridge.player
      .sendMessage({
        uuid,
        text:
          "<gold>[Voidborn]</gold> <gray>Talk to <yellow>Officer Vance</yellow> at the hub to start your first mission.",
      })
      .catch(() => undefined);
    log.info("Session", `starter kit delivered to ${name}`);
  }

  /**
   * Persist every dirty session in a single bulk-write. Called by the tick
   * orchestrator on the slow flush cadence.
   */
  async flushDirty(): Promise<number> {
    const dirty = this.all().filter((s) => s.dirty);
    if (dirty.length === 0) return 0;
    const docs = dirty.map((s) => s.state);
    const persisted = await PlayerRepo.flushMany(docs).catch((e) => {
      log.error("Session", "bulk flush failed", e);
      return 0;
    });
    if (persisted > 0) {
      for (const s of dirty) s.clearDirty();
    }
    return persisted;
  }
}
