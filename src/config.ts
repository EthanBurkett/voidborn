/**
 * Centralized runtime config. Values from process.env with sane defaults.
 *
 * Validated once at boot. Throwing here aborts startup — better than
 * surfacing the typo on the 47th tick.
 */
export interface Config {
  websocketUrl: string;
  typecraftSecret: string | undefined;
  mongoUrl: string;
  tickMs: number;
  worldSeed: string;
}

export function loadConfig(): Config {
  const tickMsRaw = process.env.TICK_MS ?? "200";
  const tickMs = Number.parseInt(tickMsRaw, 10);
  if (!Number.isFinite(tickMs) || tickMs < 50 || tickMs > 5000) {
    throw new Error(`TICK_MS must be 50..5000, got "${tickMsRaw}"`);
  }
  return {
    websocketUrl: process.env.WEBSOCKET_URL ?? "ws://127.0.0.1:3001",
    typecraftSecret: process.env.TYPECRAFT_SECRET,
    mongoUrl: process.env.MONGO_URL ?? "mongodb://localhost:27017/voidborn",
    tickMs,
    worldSeed: process.env.WORLD_SEED ?? "voidborn-default",
  };
}

/** Constants that don't change at runtime. Keep these here for findability. */
export const CONST = {
  // Mongo flush interval. Multiplied by tickMs gives the wall-clock cadence:
  // 50 ticks * 200ms = 10s.
  mongoFlushEveryTicks: 50,
  // HUD action-bar refresh cadence.
  hudEveryTicks: 3, // 3 * 200ms = 600ms
  // Zone re-check cadence.
  zoneEveryTicks: 5, // 1 Hz
  // Tick budget. Warn if a tick exceeds this; skip the NEXT tick if it overshoots
  // by 2x.
  tickWarnMs: 50,
  tickSkipMs: 150,

  /** Voidborn lives in a dedicated world. Vanilla worlds are ignored. */
  worldName: "voidborn",
  /** Spawn coords inside the voidborn world. y=65 lands on top of the hub. */
  spawn: { x: 0.5, y: 65, z: 0.5 } as const,
} as const;
