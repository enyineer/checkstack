import type { ShutdownHook } from "@checkstack/backend-api";
import type { CleanupHandler } from "@checkstack/backend-api";
import { runWithTimeout, type ShutdownClock } from "./run-with-timeout";

/** Default time budget of one plugin shutdown hook / cleanup handler. */
export const DEFAULT_HOOK_TIMEOUT_MS = 10_000;

export interface PluginShutdownLogger {
  info: (message: string) => void;
  warn: (message: string, error?: unknown) => void;
  error: (message: string, error?: unknown) => void;
}

export interface PluginShutdownResult {
  ran: number;
  failed: number;
  timedOut: number;
  skipped: number;
}

/**
 * Runs every plugin's shutdown hooks, then its cleanup handlers, in REVERSE
 * dependency order (dependents first) so a plugin can still use the services
 * of the plugins it depends on while it shuts down.
 *
 * - `initOrder` is the topological init order (dependencies first).
 * - Plugins that are not in `initOrder` (installed at runtime) go first.
 * - Within a plugin, hooks run LIFO, then cleanups LIFO.
 * - Entries are CONSUMED from the maps, so each runs at most once and a later
 *   deregistration does not run a cleanup again.
 * - Each hook has its own timeout, capped by the remaining phase budget; a
 *   throwing or hanging hook is logged and never blocks the others.
 * - `phase: "quiesce"` runs ONLY the hooks declared `phase: "quiesce"` (stop
 *   intake, end long-lived streams) and consumes them; cleanups and the other
 *   hooks stay for the later `"flush"` pass (the default), which runs whatever
 *   is left.
 */
export async function runPluginShutdown({
  initOrder,
  hooks,
  cleanups,
  defaultTimeoutMs = DEFAULT_HOOK_TIMEOUT_MS,
  phaseDeadline,
  phase = "flush",
  clock,
  logger,
}: {
  initOrder: readonly string[];
  hooks: Map<string, ShutdownHook[]>;
  cleanups: Map<string, CleanupHandler[]>;
  defaultTimeoutMs?: number;
  /** Absolute epoch ms by which the whole phase must be over. */
  phaseDeadline?: number;
  /** Which hooks to run; see the function comment. Defaults to `"flush"`. */
  phase?: "quiesce" | "flush";
  clock: ShutdownClock;
  logger: PluginShutdownLogger;
}): Promise<PluginShutdownResult> {
  const known = new Set(initOrder);
  const extra = [...new Set([...hooks.keys(), ...cleanups.keys()])].filter(
    (id) => !known.has(id),
  );
  const order = [...extra, ...initOrder.toReversed()];
  const result: PluginShutdownResult = {
    ran: 0,
    failed: 0,
    timedOut: 0,
    skipped: 0,
  };

  const runOne = async ({
    label,
    run,
    timeoutMs,
  }: {
    label: string;
    run: Parameters<typeof runWithTimeout>[0]["run"];
    timeoutMs: number;
  }) => {
    const remaining =
      phaseDeadline === undefined ? Infinity : phaseDeadline - clock.now();
    if (remaining <= 0) {
      result.skipped += 1;
      logger.warn(`Skipping ${label}: shutdown time budget exhausted`);
      return;
    }
    const outcome = await runWithTimeout({
      run,
      timeoutMs: Math.min(timeoutMs, remaining),
      clock,
    });
    result.ran += 1;
    if (outcome.status === "timeout") {
      result.timedOut += 1;
      logger.error(`${label} timed out`);
    } else if (outcome.status === "error") {
      result.failed += 1;
      logger.error(`${label} failed`, outcome.error);
    }
  };

  for (const pluginId of order) {
    const allHooks = hooks.get(pluginId) ?? [];
    const pluginHooks =
      phase === "quiesce"
        ? allHooks.filter((hook) => hook.phase === "quiesce")
        : allHooks;
    if (phase === "quiesce") {
      const rest = allHooks.filter((hook) => hook.phase !== "quiesce");
      if (rest.length > 0) hooks.set(pluginId, rest);
      else hooks.delete(pluginId);
    } else {
      hooks.delete(pluginId);
    }
    for (const hook of pluginHooks.toReversed()) {
      await runOne({
        label: `Shutdown hook "${hook.name}" of ${pluginId}`,
        run: hook.run,
        timeoutMs: hook.timeoutMs ?? defaultTimeoutMs,
      });
    }
    if (phase === "quiesce") continue;
    const pluginCleanups = cleanups.get(pluginId) ?? [];
    cleanups.delete(pluginId);
    for (const cleanup of pluginCleanups.toReversed()) {
      await runOne({
        label: `Cleanup handler "${cleanup.name}" of ${pluginId}`,
        run: async () => {
          await cleanup.run({ reason: "shutdown" });
        },
        timeoutMs: defaultTimeoutMs,
      });
    }
  }
  return result;
}
