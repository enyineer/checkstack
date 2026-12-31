import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import type { Logger } from "@checkstack/common";
import type { TemplateContext } from "@checkstack/template-engine";
import { renderTemplatableConfig } from "@checkstack/backend-api";
import {
  allowedHostsOf,
  collectorErrorMessage,
  type CollectorRunContext,
  type RegisteredCollector,
  type HealthCheckStrategy,
  type TransportTimings,
} from "@checkstack/healthcheck-backend-api";
import { assertAllowedDestinations } from "@checkstack/healthcheck-backend-api/host";

/**
 * The shared health-check execution engine used by BOTH the core queue
 * executor and the satellite agent.
 *
 * ## Why this is shared
 *
 * The two executors run in different worlds - the core resolves secrets from
 * its database and persists runs to Postgres; the satellite resolves secrets
 * just-in-time over its socket and buffers a result message back - but the
 * MIDDLE of a run is identical: render the templatable config against the run's
 * environment/system context, build the transport client, run each collector,
 * and assemble a pass/fail outcome.
 *
 * That middle used to be a hand-maintained COPY in each executor, and the copies
 * drifted: when the core grew the `{{ environment.* }}` / `{{ system.metadata.*
 * }}` templating pass, the satellite copy was never updated, so custom-field
 * templates silently rendered to nothing on satellite runs. Sharing the middle
 * makes that class of drift impossible - the templating pass runs here, once,
 * for both callers.
 *
 * ## The shared invariant vs the injected edges
 *
 * This engine owns the INVARIANT sequence that must never differ between
 * callers, in this order:
 *
 * 1. render the strategy config's `x-templatable` fields, compare its
 *    destinations with the check's allowed hosts, then build the client;
 * 2. per collector: resolve its secrets, prepare its config, **render its
 *    `x-templatable` fields**, compare its destinations too, execute it;
 * 3. assemble the pass/fail outcome, and always close the client.
 *
 * Everything that genuinely differs between the core and the satellite is an
 * injected hook, so each caller keeps its own secret sourcing and result
 * post-processing without being able to reorder or skip the shared steps:
 *
 * - `resolveSecretEnv` - where a collector's secret env comes from (DB resolver
 *   vs JIT socket fetch).
 * - `prepareCollectorConfig` - how the pre-template config is obtained (the core
 *   inflates + migrates; the satellite applies its relayed override or the raw
 *   entry).
 * - `mapResult` / `mapError` - what a finished collector result becomes (the
 *   core evaluates assertions, strips ephemeral fields, and annotates; the
 *   satellite passes the raw result through and lets the core evaluate
 *   assertions on ingest).
 *
 * The engine feeds each caller's `prepareCollectorConfig` output through the
 * shared templating pass BEFORE execution, so a hook cannot accidentally skip
 * templating - which is exactly the bug that motivated this module.
 */

/**
 * Build the templating context for a run from its curated run-context. Shared
 * so the core and satellite render `{{ environment.* }}` / `{{ system.* }}`
 * against byte-identical inputs.
 *
 * `environment` is the resolved environment's verbatim custom fields (or `{}`
 * for an env-less run, so a reference renders to empty string rather than
 * throwing); `check` and `system` carry the curated structural metadata,
 * exposing `{{ system.metadata.<key> }}` for system custom fields.
 */
export function buildTemplateContext(
  runContext: CollectorRunContext,
): TemplateContext {
  return {
    environment: runContext.environment?.fields ?? {},
    check: runContext.check,
    system: runContext.system,
  };
}

/** A run's or a collector's graded outcome. */
export type CollectionVerdict = "healthy" | "degraded" | "unhealthy";

const VERDICT_RANK: Record<CollectionVerdict, number> = {
  healthy: 0,
  degraded: 1,
  unhealthy: 2,
};

/** The worse of two verdicts. */
export function worseCollectionVerdict(
  a: CollectionVerdict,
  b: CollectionVerdict,
): CollectionVerdict {
  return VERDICT_RANK[b] > VERDICT_RANK[a] ? b : a;
}

/** A collector's finished, storage-ready outcome. */
export interface CollectorOutcome {
  /** Key under which {@link storedResult} is filed in `collectorResults`. */
  storageKey: string;
  /** False when this collector failed (threw, errored, or failed an assertion). */
  success: boolean;
  /** The failure message when `success` is false; drives the run's error. */
  error?: string;
  /**
   * The collector's verdict. A failed rule of severity `degraded` makes it
   * `degraded`; a transport error or an `unhealthy` rule makes it
   * `unhealthy`. Defaults from `success` (true => healthy, false =>
   * unhealthy) when the caller does not grade results.
   */
  verdict?: CollectionVerdict;
  /** The value stored under `storageKey`, already post-processed by the caller. */
  storedResult: Record<string, unknown>;
}

/** The strategy's word for where it connects; a hook that throws never fails the run. */
function describeTarget({
  strategy,
  config,
}: {
  strategy: HealthCheckStrategy;
  config: unknown;
}): string | undefined {
  const parsed = z.record(z.string(), z.unknown()).safeParse(config);
  if (!parsed.success) return undefined;
  try {
    return strategy.describeTarget?.({ config: parsed.data });
  } catch {
    return undefined;
  }
}

/** The result of running a check's transport + collectors, sink-agnostic. */
export interface HealthCheckCollectionOutcome {
  /** Whether the transport client was successfully built. */
  connected: boolean;
  /**
   * True when the sequence itself threw or timed out (the client could not be
   * built, or a hard timeout fired) - as opposed to completing with some
   * collector reporting a failure. Callers that render a distinct
   * transport-failure result (the core) branch on this; a caller that treats
   * both the same (the satellite) can ignore it.
   */
  aborted: boolean;
  /** Time to build the client, when it was built. */
  connectionTimeMs?: number;
  /**
   * The transport client's surfaced sub-phase timings (DNS / connect / TLS /
   * ...), captured before the client was closed. Present only when the strategy
   * populated them; callers lift it into the run's `metadata.timings`.
   */
  clientTimings?: TransportTimings;
  /** Total wall time of the build + collect sequence. */
  latencyMs: number;
  /** Whether any collector failed (or the sequence threw/timed out). */
  hasCollectorError: boolean;
  /**
   * The run's verdict: the worst collector verdict. `unhealthy` when the
   * sequence aborted. A run whose only failures are `degraded` rules is
   * `degraded`, not `unhealthy`.
   */
  verdict: CollectionVerdict;
  /** The thrown error when {@link aborted}; callers classify its stage. */
  abortError?: unknown;
  /** Where the check connected to ("orders-db:5432"), from the rendered config, when {@link aborted}. */
  target?: string;
  /** The first failure message, when there was one. */
  errorMessage?: string;
  /** Each collector's stored result, keyed by its storage key. */
  collectorResults: Record<string, unknown>;
}

/**
 * A collector's result as the hooks see it: the transport failure is flattened
 * to its message (a collector may report a bare string or a structured
 * failure).
 */
export interface EngineCollectorResult {
  result: unknown;
  /** Set only when the probe could not complete (a transport failure). */
  error?: string;
}

/** What the engine itself needs to know about a collector entry. */
export interface CollectionEntry {
  /** The collector's qualified id. */
  collectorId: string;
}

/** Injected, caller-specific edges around the shared execution sequence. */
export interface HealthCheckCollectionHooks<TEntry extends CollectionEntry> {
  /** Resolve the registered collector for an entry (both callers share the registry). */
  getCollector(entry: TEntry): RegisteredCollector | undefined;
  /**
   * Resolve this collector's declared secret env for the run, or `undefined`
   * when it declares none. Runs BEFORE the config is prepared and templated, so
   * `${{ secrets.* }}` (a separate channel) is always resolved before
   * `{{ ... }}` templating.
   */
  resolveSecretEnv?(
    entry: TEntry,
    registered: RegisteredCollector,
  ): Promise<Record<string, string> | undefined>;
  /**
   * Produce the collector's final PRE-TEMPLATE config: secret-resolved and (on
   * the core) migrated. The engine then renders its `x-templatable` fields and
   * executes it - the hook must not do the templating itself.
   */
  prepareCollectorConfig(
    entry: TEntry,
    registered: RegisteredCollector,
  ): Promise<Record<string, unknown>>;
  /**
   * Register a value a collector learned during the run (an extracted token)
   * with the run's secret masker. Optional: a caller without a masker omits it.
   */
  registerSecretValue?(value: string): void;
  /** Turn a successful collector result into its stored outcome. */
  mapResult(args: {
    entry: TEntry;
    registered: RegisteredCollector;
    collectorResult: EngineCollectorResult;
  }): CollectorOutcome;
  /**
   * Turn a collector that threw, or that is not installed, into its stored
   * (failed) outcome.
   */
  mapError(args: {
    entry: TEntry;
    error: unknown;
  }): CollectorOutcome;
}

export interface RunHealthCheckCollectionParams<TEntry extends CollectionEntry> {
  strategy: HealthCheckStrategy;
  /**
   * How long the client's `close()` may take before the run moves on without
   * it (default {@link CLIENT_CLOSE_TIMEOUT_MS}). The teardown wait is never
   * part of the run's latency.
   */
  closeTimeoutMs?: number;
  /**
   * The strategy config, already secret-resolved by the caller. The engine
   * renders its `x-templatable` fields before building the client.
   */
  strategyConfig: unknown;
  collectors: TEntry[];
  runContext: CollectorRunContext;
  /** The transport strategy id, passed to each collector as `pluginId`. */
  pluginId: string;
  logger: Logger;
  /**
   * Hard timeout (ms) wrapping the whole build + collect sequence. Core and
   * satellite both pass the check's own timeout (see
   * {@link DEFAULT_CHECK_TIMEOUT_MS}): not every strategy bounds each of its
   * phases, so without it a target that accepts the connection and then stays
   * silent would never be reported. On timeout the outcome reports the failure
   * and the client is still closed.
   */
  timeoutMs?: number;
  hooks: HealthCheckCollectionHooks<TEntry>;
}

/** The hard timeout of a check whose config carries none. */
export const DEFAULT_CHECK_TIMEOUT_MS = 60_000;

/** How long a transport client may take to close before the run moves on. */
export const CLIENT_CLOSE_TIMEOUT_MS = 5000;

/**
 * Await a client's `close()` inside a bounded teardown window. A failing or
 * hanging close is swallowed (and the wait abandoned after
 * {@link CLIENT_CLOSE_TIMEOUT_MS}): a broken teardown must never mask the run
 * outcome or stall the executor.
 */
async function closeClientBounded({
  client,
  timeoutMs = CLIENT_CLOSE_TIMEOUT_MS,
}: {
  client: { close(): Promise<void> };
  timeoutMs?: number;
}): Promise<void> {
  let handle: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      client.close(),
      new Promise<void>((resolve) => {
        handle = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // Best-effort close.
  } finally {
    if (handle !== undefined) clearTimeout(handle);
  }
}

/**
 * Run one health check's transport + collectors for ONE resolved environment,
 * returning a sink-agnostic {@link HealthCheckCollectionOutcome}. The caller
 * turns that into a persisted run (core) or a result message (satellite).
 */
export async function runHealthCheckCollection<TEntry extends CollectionEntry>({
  strategy,
  closeTimeoutMs,
  strategyConfig,
  collectors,
  runContext,
  pluginId,
  logger,
  timeoutMs,
  hooks,
}: RunHealthCheckCollectionParams<TEntry>): Promise<HealthCheckCollectionOutcome> {
  const templateContext = buildTemplateContext(runContext);
  const start = performance.now();

  let connected = false;
  let target: string | undefined;
  let connectionTimeMs: number | undefined;
  let connectedClient:
    | Awaited<ReturnType<HealthCheckStrategy["createClient"]>>
    | undefined;
  const collectorResults: Record<string, unknown> = {};
  let hasCollectorError = false;
  let errorMessage: string | undefined;
  let verdict: CollectionVerdict = "healthy";

  // Captured before `close()` in the finally, so a caller can lift the
  // strategy's sub-phase timings even though the engine owns the client. Only
  // present, finite, non-negative phases survive, so a caller can store the
  // result directly as `metadata.timings` (an all-empty timings object becomes
  // `undefined` and is omitted).
  const readClientTimings = (): TransportTimings | undefined => {
    const raw = connectedClient?.timings;
    if (!raw) return undefined;
    const filtered: TransportTimings = {};
    let any = false;
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        filtered[key as keyof TransportTimings] = value;
        any = true;
      }
    }
    return any ? filtered : undefined;
  };

  // Aborted when the hard timeout fires, so a strategy/collector that honors
  // the (optional) signal can tear its transport down instead of leaving a
  // socket/query/process running after the run was already reported.
  const abortController = new AbortController();
  const { signal } = abortController;
  let timedOut = false;
  // Wall time of the build + collect sequence, captured BEFORE the (awaited)
  // client teardown so closing a slow transport never inflates the latency.
  let workElapsedMs: number | undefined;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const work = (async () => {
      // (1) Render the strategy config's templatable fields, THEN connect - so
      // each environment/system gets its own rendered client config.
      const renderedStrategyConfig = renderTemplatableConfig({
        config: strategyConfig,
        schema: strategy.config.schema,
        context: templateContext,
      });
      target = describeTarget({ strategy, config: renderedStrategyConfig });
      // The rendered address, not the template: system and environment fields
      // are edited by people who may not use this check's credentials.
      const allowedHosts = allowedHostsOf({ config: renderedStrategyConfig });
      assertAllowedDestinations({
        allowedHosts,
        schema: strategy.config.schema,
        config: renderedStrategyConfig,
      });
      const built = await strategy.createClient({
        config: renderedStrategyConfig,
        signal,
      });
      if (timedOut) {
        // The build finished after the run already timed out and returned:
        // nobody will use (or close) this client, so release it now.
        await closeClientBounded({ client: built, timeoutMs: closeTimeoutMs });
        return;
      }
      connectedClient = built;
      connected = true;
      connectionTimeMs = Math.round(performance.now() - start);
      if (collectors.length === 0 && built.connectionProblem !== undefined) {
        // Only the connection is checked, so its own settings decide.
        hasCollectorError = true;
        verdict = "unhealthy";
        errorMessage = built.connectionProblem;
        return;
      }

      // (2) Run collectors in parallel. Each collector's config is templated
      // HERE, after the caller's secret/prepare hooks, so the render pass can
      // never be skipped by a caller.
      // Every item is prepared (secrets, templates) before the first one runs, so
      // the items start together and in the order of the check: how long one
      // item's secret takes to resolve never decides who uses the connection
      // first.
      const prepared = await Promise.all(
        collectors.map(async (entry) => {
          const registered = hooks.getCollector(entry);
          if (!registered) {
            // Like a missing strategy: a probe that cannot run has failed.
            // Leaving it out would report the check healthy while its rules
            // are no longer looked at.
            const error = new Error(
              `Collector ${entry.collectorId} is not installed, so this check cannot run. Install the plugin that provides it, or remove the collector from the check.`,
            );
            logger.warn(error.message);
            return { entry, ready: false as const, error };
          }
          try {
            const secretEnv = await hooks.resolveSecretEnv?.(entry, registered);
            const preparedConfig = await hooks.prepareCollectorConfig(
              entry,
              registered,
            );
            const config = renderTemplatableConfig({
              config: preparedConfig,
              schema: registered.collector.config.schema,
              context: templateContext,
            });
            assertAllowedDestinations({
              allowedHosts,
              schema: registered.collector.config.schema,
              config,
            });
            return { entry, registered, ready: true as const, config, secretEnv };
          } catch (error) {
            return { entry, ready: false as const, error };
          }
        }),
      );
      const settled = await Promise.allSettled(
        prepared.map(async (item): Promise<CollectorOutcome> => {
            if (!item.ready) {
              return hooks.mapError({ entry: item.entry, error: item.error });
            }
            const { entry, registered } = item;
            try {
              const collectorResult = await registered.collector.execute({
                config: item.config,
                client: connectedClient!.client,
                pluginId,
                runContext,
                signal,
                ...(item.secretEnv ? { secretEnv: item.secretEnv } : {}),
                ...(hooks.registerSecretValue
                  ? { registerSecretValue: hooks.registerSecretValue }
                  : {}),
              });
              return hooks.mapResult({
                entry,
                registered,
                collectorResult: {
                  result: collectorResult.result,
                  ...(collectorResult.error === undefined
                    ? {}
                    : {
                        error: collectorErrorMessage({
                          error: collectorResult.error,
                        }),
                      }),
                },
              });
            } catch (error) {
              return hooks.mapError({ entry, error });
            }
          }),
      );

      for (const outcome of settled) {
        if (outcome.status === "rejected") {
          // The per-collector body catches its own errors, so this is a
          // defensive path; treat it as a collector failure.
          hasCollectorError = true;
          verdict = "unhealthy";
          if (!errorMessage) errorMessage = String(outcome.reason);
          continue;
        }
        const value = outcome.value;
        collectorResults[value.storageKey] = value.storedResult;
        const collectorVerdict: CollectionVerdict =
          value.verdict ??
          (!value.success || value.error ? "unhealthy" : "healthy");
        verdict = worseCollectionVerdict(verdict, collectorVerdict);
        if (!value.success || value.error) {
          hasCollectorError = true;
          if (!errorMessage) errorMessage = value.error;
        }
      }
    })();

    // If the timeout wins the race, `work` may still reject later (e.g. a
    // build that fails after the timeout); swallow that so it never surfaces
    // as an unhandled rejection. The awaited race below still observes it.
    work.catch(() => {});

    await (timeoutMs === undefined
      ? work
      : Promise.race([
          work,
          new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => {
              timedOut = true;
              const error = new Error(`Execution timeout after ${timeoutMs}ms`);
              abortController.abort(error);
              reject(error);
            }, timeoutMs);
          }),
        ]));
    workElapsedMs = Math.round(performance.now() - start);
  } catch (error) {
    workElapsedMs = Math.round(performance.now() - start);
    // A thrown build (createClient) or a timeout lands here. `connected`
    // reflects whether the client was built, mirroring the pre-extraction
    // executors' `metadata.connected`.
    return {
      connected,
      aborted: true,
      connectionTimeMs,
      clientTimings: readClientTimings(),
      latencyMs: workElapsedMs ?? Math.round(performance.now() - start),
      hasCollectorError: true,
      verdict: "unhealthy",
      abortError: error,
      ...(target ? { target } : {}),
      errorMessage: errorMessage ?? extractErrorMessage(error),
      collectorResults,
    };
  } finally {
    // Clear the hard-timeout timer as soon as the work settles, so a fast run
    // does not keep a dangling timer (and its closure) alive for timeoutMs.
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    if (connectedClient) {
      await closeClientBounded({
        client: connectedClient,
        timeoutMs: closeTimeoutMs,
      });
    }
  }

  return {
    connected,
    aborted: false,
    connectionTimeMs,
    clientTimings: readClientTimings(),
    latencyMs: workElapsedMs ?? Math.round(performance.now() - start),
    hasCollectorError,
    verdict,
    errorMessage,
    collectorResults,
  };
}
