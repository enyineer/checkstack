/**
 * What a check whose stored strategy is no longer registered records.
 *
 * A configuration outlives the plugin that supplied its strategy (the plugin
 * was uninstalled, or the id was never valid: ids are `<pluginId>.<strategyId>`).
 * The executor used to log a warning and return, so the check never produced a
 * run and the system stayed `unknown` forever - a dead probe that looked like a
 * check nobody had run yet.
 *
 * A probe that cannot run is a TRANSPORT failure (see healthcheck-collectors.md),
 * so it records an `unhealthy` run with an `error`, exactly like a connect
 * failure. The stored configuration is untouched: installing the plugin again
 * makes the next tick run normally.
 */

/** The message shown on the run and the system's status. */
export function missingStrategyMessage({
  strategyId,
}: {
  strategyId: string;
}): string {
  return `Strategy ${strategyId} is not installed, so this check cannot run. Install the plugin that provides it, or change the check's strategy.`;
}

/**
 * The `persistRunAndReact` arguments for a missing-strategy run. Pure, so the
 * recorded VALUES are pinned by a test (the executor's mock database cannot
 * service the insert/aggregate chain).
 */
export function buildMissingStrategyRun({
  environmentId,
  strategyId,
}: {
  /** The single (config, system, env) slice this job owns. */
  environmentId: string | null;
  strategyId: string;
}): {
  status: "unhealthy";
  environmentId: string | null;
  sourceLabel: string;
  result: Record<string, unknown>;
} {
  const message = missingStrategyMessage({ strategyId });
  return {
    status: "unhealthy",
    environmentId,
    sourceLabel: "Local",
    result: {
      status: "unhealthy",
      message,
      metadata: {
        connected: false,
        error: message,
        strategyMissing: true,
        transport: { message },
      },
    },
  };
}
