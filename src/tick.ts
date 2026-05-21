import { CONST } from "./config";
import { log } from "./lib/log";

/**
 * A subsystem registered to run on the master tick. `everyTicks` is the
 * divider: `1` = every tick, `5` = every 5th tick, etc.
 */
export interface TickSubsystem {
  name: string;
  everyTicks: number;
  run(tickIndex: number): Promise<void> | void;
}

/**
 * Master game-loop orchestrator. Non-reentrant: if a tick takes longer than
 * `CONST.tickSkipMs`, the next tick is skipped (one). Emits a warning when
 * a tick exceeds `CONST.tickWarnMs`.
 *
 * Subsystems are added before `start()`. Each is invoked on its divider, in
 * registration order, sequentially within a tick (so a slow subsystem can
 * starve later ones — that's intentional, lets us notice).
 */
export class TickOrchestrator {
  private readonly subsystems: TickSubsystem[] = [];
  private interval?: NodeJS.Timeout;
  private tickIndex = 0;
  private busy = false;
  private skipNext = false;

  constructor(private readonly tickMs: number) {}

  add(sub: TickSubsystem): void {
    if (sub.everyTicks < 1) throw new Error(`${sub.name}.everyTicks must be >= 1`);
    this.subsystems.push(sub);
  }

  start(): void {
    if (this.interval) return;
    this.interval = setInterval(() => {
      void this.runTick();
    }, this.tickMs);
    log.info("Tick", `started @ ${this.tickMs}ms (${(1000 / this.tickMs).toFixed(1)} Hz)`);
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval);
    this.interval = undefined;
  }

  private async runTick(): Promise<void> {
    if (this.busy) return;
    if (this.skipNext) {
      this.skipNext = false;
      this.tickIndex++;
      return;
    }
    this.busy = true;
    const idx = this.tickIndex++;
    const t0 = performance.now();
    try {
      for (const sub of this.subsystems) {
        if (idx % sub.everyTicks !== 0) continue;
        try {
          await sub.run(idx);
        } catch (e) {
          log.error("Tick", `subsystem ${sub.name} threw`, e);
        }
      }
    } finally {
      const dt = performance.now() - t0;
      if (dt > CONST.tickSkipMs) {
        log.warn("Tick", `tick ${idx} took ${dt.toFixed(0)}ms — skipping next`);
        this.skipNext = true;
      } else if (dt > CONST.tickWarnMs) {
        log.warn("Tick", `tick ${idx} took ${dt.toFixed(0)}ms`);
      } else if (process.env.LOG_TICK === "1") {
        log.debug("Tick", `tick ${idx} ${dt.toFixed(1)}ms`);
      }
      this.busy = false;
    }
  }
}
