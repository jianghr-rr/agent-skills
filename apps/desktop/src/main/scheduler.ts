import {
  checkAssetUpdates,
  refreshSourceDiscoveries,
  type StudioEngineContext,
} from "@skill-studio/engine";

export const DEFAULT_AUTO_CHECK_INTERVAL_HOURS = 6;
const MS_PER_HOUR = 60 * 60 * 1000;

export interface RuntimeSchedulerOptions {
  readonly startupDelayMs?: number;
  readonly nowFn?: () => number;
}

/**
 * In-process runtime-only asynchronous update & discovery check scheduler (`FR-011`, `R-07`, `T038`).
 * - Never registers login items or background OS daemons.
 * - Triggers non-blocking async check on startup ONLY when `lastAutoCheckAt` is overdue (`>= intervalHours`),
 *   and periodically while the desktop window remains open.
 * - Destroys all timers immediately on `stop()` when the application exits.
 */
export class RuntimeUpdateScheduler {
  private readonly getContext: () => StudioEngineContext;
  private readonly startupDelayMs: number;
  private readonly nowFn: () => number;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private inFlight = false;

  constructor(getContext: () => StudioEngineContext, options: RuntimeSchedulerOptions = {}) {
    this.getContext = getContext;
    this.startupDelayMs = options.startupDelayMs ?? 1_200;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  get isActive(): boolean {
    return !this.stopped && (this.startupTimer !== null || this.periodicTimer !== null);
  }

  start(): void {
    this.stop();
    this.stopped = false;

    const ctx = this.getContext();
    const store = ctx.getExistingSqliteStoreOrNull();
    const intervalHours =
      store?.getSetting<number>("autoCheckIntervalHours", DEFAULT_AUTO_CHECK_INTERVAL_HOURS) ??
      DEFAULT_AUTO_CHECK_INTERVAL_HOURS;

    if (!Number.isFinite(intervalHours) || intervalHours <= 0) {
      // Manual-only mode (`0` hours)
      return;
    }

    const intervalMs = intervalHours * MS_PER_HOUR;
    const lastAutoCheckAt = store?.getSetting<string | null>("lastAutoCheckAt", null) ?? null;

    if (lastAutoCheckAt) {
      const lastMs = Date.parse(lastAutoCheckAt);
      if (!Number.isNaN(lastMs) && this.nowFn() - lastMs >= intervalMs) {
        this.startupTimer = setTimeout(() => {
          this.startupTimer = null;
          void this.runCheckCycle();
        }, this.startupDelayMs);
        this.startupTimer.unref?.();
      }
    }

    this.periodicTimer = setInterval(() => {
      void this.runCheckCycle();
    }, intervalMs);
    this.periodicTimer.unref?.();
  }

  async runCheckCycle(): Promise<boolean> {
    if (this.stopped || this.inFlight) {
      return false;
    }
    this.inFlight = true;
    try {
      const ctx = this.getContext();
      const activeLib = ctx.resolveEffectiveLibrary({ requireActive: false });
      if (!activeLib) {
        return false;
      }

      await refreshSourceDiscoveries(ctx);
      if (this.stopped) {
        return false;
      }
      await checkAssetUpdates(ctx);

      if (!this.stopped && !ctx.dryRun) {
        const nowIso = new Date(this.nowFn()).toISOString();
        ctx.withWriteLockSync(() => {
          ctx.sqliteStore.setSetting("lastAutoCheckAt", nowIso, nowIso);
        });
      }
      return true;
    } catch {
      // Non-blocking background check never crashes the desktop UI process
      return false;
    } finally {
      this.inFlight = false;
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.startupTimer !== null) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.periodicTimer !== null) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }
}
