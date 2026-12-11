import type {
  AuthUser,
  BaseStrategyConfig,
  CollectorRegistry,
  CollectorRunContext,
  HealthCheckRegistry,
  Logger,
} from "@checkstack/backend-api";
import type { CacheProvider } from "@checkstack/cache-api";
import {
  extractErrorMessage,
  resolveText,
  type ResultEnvelope,
} from "@checkstack/common";
import {
  runToResultEnvelope,
  type CollectorConfigEntry,
  type EnvelopeCollectorInfo,
} from "@checkstack/healthcheck-common";
import { runHealthCheckCollection } from "@checkstack/healthcheck-execution";
import type {
  ResultMessage,
  SatelliteAssignment,
  SatelliteEnvironment,
} from "@checkstack/satellite-common";
import { maskSecrets, maskSecretsDeep, secretEnvMappingSchema } from "@checkstack/secrets-common";
import {
  abortedRunResult,
  buildCoreCollectionHooks,
  completedRunResult,
} from "./core-collection-hooks";
import { inflateConfigSecrets, type HealthCheckSecretsDeps } from "./config-secrets";
import type { EffectiveEnvironment } from "./effective-environments";
import { liftRunCaptures } from "./run-capture-store";
import { gradeSatelliteResult } from "./satellite-grading";

// ─── Rate limit ──────────────────────────────────────────────────────────────

/** "Test now" runs a real probe: at most this many per user per window. */
export const TEST_NOW_LIMIT_PER_WINDOW = 10;
/** Fixed window of the per-user limit. */
export const TEST_NOW_WINDOW_MS = 60_000;

interface RateWindow {
  count: number;
  windowStart: number;
}

/**
 * Fixed-window, per-key limiter on the SHARED cache, so the limit holds across
 * pods (the same pattern as the verification-code issue limiter). A cache
 * failure fails OPEN: the probe still runs under the role gate.
 */
export function createTestNowRateLimiter({
  getCache,
  limit = TEST_NOW_LIMIT_PER_WINDOW,
  windowMs = TEST_NOW_WINDOW_MS,
}: {
  getCache: () => CacheProvider;
  limit?: number;
  windowMs?: number;
}) {
  return {
    async take({
      key,
      now,
    }: {
      key: string;
      now: number;
    }): Promise<{ allowed: true } | { allowed: false; retryAfterMs: number }> {
      const cacheKey = `test-now:${key}`;
      let window: RateWindow = { count: 0, windowStart: now };
      try {
        const stored = await getCache().get<RateWindow>(cacheKey);
        if (stored && now - stored.windowStart < windowMs) window = stored;
      } catch {
        return { allowed: true };
      }
      if (window.count >= limit) {
        return {
          allowed: false,
          retryAfterMs: Math.max(1000, window.windowStart + windowMs - now),
        };
      }
      try {
        await getCache().set<RateWindow>(
          cacheKey,
          { count: window.count + 1, windowStart: window.windowStart },
          Math.max(1000, window.windowStart + windowMs - now),
        );
      } catch {
        // Fail open (see above).
      }
      return { allowed: true };
    },
  };
}

export type TestNowRateLimiter = ReturnType<typeof createTestNowRateLimiter>;

/** The per-caller rate-limit key: a user, an application or a service. */
export function rateLimitKeyOf(user: AuthUser | undefined): string {
  if (!user) return "anonymous";
  return user.type === "service"
    ? `service:${user.pluginId}`
    : `${user.type}:${user.id}`;
}

// ─── Run ─────────────────────────────────────────────────────────────────────

/** Default and maximum time a test may run (the real run's default). */
const DEFAULT_TEST_TIMEOUT_MS = 60_000;
const MAX_TEST_TIMEOUT_MS = 120_000;
/** Extra wait for a satellite's answer to travel back. */
const SATELLITE_ROUND_TRIP_MS = 15_000;
/** Scope id of a draft that has no stored check (holds no internal secrets). */
export const DRAFT_CONFIGURATION_ID = "draft";

/** Raised for a draft that cannot run as asked (wrong ids, offline satellite). */
export class TestNowRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestNowRequestError";
  }
}

export interface TestNowDraft {
  strategyId: string;
  /** Strategy config, stored secrets already merged in for an edit. */
  config: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
  existingConfigurationId?: string;
  configurationName?: string;
  system?: { id: string; name: string; metadata: Record<string, unknown> };
  environment?: EffectiveEnvironment;
  satelliteId?: string;
}

export interface TestNowDeps {
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
  logger: Logger;
  secrets?: HealthCheckSecretsDeps;
  /** Run once on a satellite, wherever its socket is (satellite-backend). */
  runOnSatellite?: (input: {
    satelliteId: string;
    message: {
      assignment: SatelliteAssignment;
      environment: SatelliteEnvironment | null;
      runSecrets?: Record<string, Record<string, string>>;
    };
    timeoutMs: number;
  }) => Promise<ResultMessage>;
  getOnlineSatelliteIds?: () => Promise<string[]>;
}

function runContextOf(draft: TestNowDraft): CollectorRunContext {
  return {
    check: {
      id: draft.existingConfigurationId ?? DRAFT_CONFIGURATION_ID,
      name: draft.configurationName ?? "Draft check",
      intervalSeconds: 60,
    },
    system: draft.system ?? { id: "", name: "", metadata: {} },
    ...(draft.environment
      ? {
          environment: {
            id: draft.environment.id,
            name: draft.environment.name,
            fields: draft.environment.fields,
          },
        }
      : {}),
  };
}

/** The display info the envelope needs for each collector of the draft. */
export function envelopeCollectorsOf({
  collectors,
  collectorRegistry,
}: {
  collectors: ReadonlyArray<CollectorConfigEntry>;
  collectorRegistry: CollectorRegistry;
}): EnvelopeCollectorInfo[] {
  return collectors.map((entry) => {
    const registered = collectorRegistry.getCollector(entry.collectorId);
    return {
      entryId: entry.id,
      label: registered
        ? resolveText(registered.collector.label)
        : entry.collectorId,
      contract: registered?.collector.resultContract.toDto(),
    };
  });
}

/**
 * Run a draft check ONCE and return the run as a ResultEnvelope. Nothing is
 * persisted: no run row, no aggregate, no capture row, no signal, no
 * notification. Runs on the core through the SAME engine and hooks as a
 * scheduled run, or on a satellite through the same execution path the
 * satellite uses for its assignments.
 */
export async function runTestNow({
  draft,
  deps,
}: {
  draft: TestNowDraft;
  deps: TestNowDeps;
}): Promise<ResultEnvelope> {
  const secretValues = new Set<string>();
  const maskText = (text: string) => maskSecrets({ text, values: secretValues });

  const strategy = deps.registry.getStrategy(draft.strategyId);
  if (!strategy) {
    throw new TestNowRequestError(`Unknown strategy "${draft.strategyId}".`);
  }
  const configurationId =
    draft.existingConfigurationId ?? DRAFT_CONFIGURATION_ID;

  let rawStrategyConfig = draft.config;
  if (deps.secrets) {
    const inflated = await inflateConfigSecrets({
      configurationId,
      scope: { kind: "strategy" },
      schema: strategy.config.schema,
      config: draft.config,
      deps: deps.secrets,
    });
    rawStrategyConfig = inflated.config;
    for (const value of inflated.values) secretValues.add(value);
  }
  const strategyConfig: BaseStrategyConfig =
    await strategy.config.parseStoredAssumingV1({ rawData: rawStrategyConfig });
  const timeoutMs = Math.min(
    strategyConfig.timeout ?? DEFAULT_TEST_TIMEOUT_MS,
    MAX_TEST_TIMEOUT_MS,
  );

  const raw = draft.satelliteId
    ? await runOnSatellite({
        draft: { ...draft, satelliteId: draft.satelliteId },
        strategyConfig: rawStrategyConfig,
        timeoutMs,
        secretValues,
        deps,
      })
    : await runOnCore({
        draft,
        strategy,
        strategyConfig,
        configurationId,
        timeoutMs,
        secretValues,
        maskText,
        deps,
      });

  // Every resolved secret is masked out of the result and the captures.
  const masked = maskSecretsDeep({ value: raw, values: secretValues });
  const { result, captures } = liftRunCaptures(masked as Record<string, unknown>);
  return runToResultEnvelope({
    run: result,
    at: new Date().toISOString(),
    location: draft.satelliteId
      ? { id: draft.satelliteId, label: `Satellite ${draft.satelliteId}` }
      : { label: "Local" },
    ...(draft.environment
      ? {
          environment: {
            id: draft.environment.id,
            label: draft.environment.name,
          },
        }
      : {}),
    collectors: envelopeCollectorsOf({
      collectors: draft.collectors,
      collectorRegistry: deps.collectorRegistry,
    }),
    captures,
  });
}

async function runOnCore({
  draft,
  strategy,
  strategyConfig,
  configurationId,
  timeoutMs,
  secretValues,
  maskText,
  deps,
}: {
  draft: TestNowDraft;
  strategy: NonNullable<ReturnType<HealthCheckRegistry["getStrategy"]>>;
  strategyConfig: BaseStrategyConfig;
  configurationId: string;
  timeoutMs: number;
  secretValues: Set<string>;
  maskText: (text: string) => string;
  deps: TestNowDeps;
}): Promise<Record<string, unknown>> {
  // The strategy builds the transport client, so its own egress guard (the
  // SSRF denylist of the HTTP strategy, for example) applies exactly as on a
  // scheduled run.
  const outcome = await runHealthCheckCollection({
    strategy,
    strategyConfig,
    collectors: draft.collectors,
    runContext: runContextOf(draft),
    pluginId: draft.strategyId,
    logger: deps.logger,
    timeoutMs,
    hooks: buildCoreCollectionHooks({
      configurationId,
      collectorRegistry: deps.collectorRegistry,
      logger: deps.logger,
      secretResolver: deps.secrets?.secretResolver,
      internalSecrets: deps.secrets?.internalSecrets,
      secretValues,
    }),
  });
  return outcome.aborted
    ? abortedRunResult({ outcome, maskText })
    : completedRunResult({ outcome });
}

async function runOnSatellite({
  draft,
  strategyConfig,
  timeoutMs,
  secretValues,
  deps,
}: {
  draft: TestNowDraft & { satelliteId: string };
  /** Secret-inflated, not yet migrated (the satellite migrates on its own). */
  strategyConfig: Record<string, unknown>;
  timeoutMs: number;
  secretValues: Set<string>;
  deps: TestNowDeps;
}): Promise<Record<string, unknown>> {
  if (!deps.runOnSatellite) {
    throw new TestNowRequestError("Satellites are not available on this instance.");
  }
  const online = (await deps.getOnlineSatelliteIds?.()) ?? [];
  if (!online.includes(draft.satelliteId)) {
    throw new TestNowRequestError(
      `Satellite ${draft.satelliteId} is offline. Start it or test from another location.`,
    );
  }

  // The satellite gets every secret resolved: config secrets inflated into the
  // configs, each collector's secretEnv as `runSecrets`.
  const configurationId =
    draft.existingConfigurationId ?? DRAFT_CONFIGURATION_ID;
  const collectors: CollectorConfigEntry[] = [];
  const runSecrets: Record<string, Record<string, string>> = {};
  for (const entry of draft.collectors) {
    const registered = deps.collectorRegistry.getCollector(entry.collectorId);
    let config = entry.config;
    if (deps.secrets && registered) {
      const inflated = await inflateConfigSecrets({
        configurationId,
        scope: { kind: "collector", entryId: entry.id },
        schema: registered.collector.config.schema,
        config: entry.config,
        deps: deps.secrets,
      });
      config = inflated.config;
      for (const value of inflated.values) secretValues.add(value);
    }
    const declared = secretEnvMappingSchema.safeParse(
      (entry.config as { secretEnv?: unknown }).secretEnv,
    );
    if (deps.secrets && declared.success && Object.keys(declared.data).length > 0) {
      const resolved = await deps.secrets.secretResolver.resolveForRun({
        secretEnv: declared.data,
      });
      runSecrets[entry.id] = resolved.env;
      for (const value of Object.values(resolved.env)) secretValues.add(value);
    }
    collectors.push({ ...entry, config });
  }

  const environment: SatelliteEnvironment | null = draft.environment
    ? {
        id: draft.environment.id,
        name: draft.environment.name,
        fields: draft.environment.fields,
      }
    : null;
  const assignment: SatelliteAssignment = {
    configId: configurationId,
    systemId: draft.system?.id ?? "",
    strategyId: draft.strategyId,
    config: strategyConfig,
    collectors,
    intervalSeconds: 60,
    configName: draft.configurationName ?? "Draft check",
    systemName: draft.system?.name ?? "",
    systemMetadata: draft.system?.metadata ?? {},
    ...(environment ? { environments: [environment] } : {}),
  };

  let reply: ResultMessage;
  try {
    reply = await deps.runOnSatellite({
      satelliteId: draft.satelliteId,
      message: {
        assignment,
        environment,
        ...(Object.keys(runSecrets).length > 0 ? { runSecrets } : {}),
      },
      timeoutMs: timeoutMs + SATELLITE_ROUND_TRIP_MS,
    });
  } catch (error) {
    throw new TestNowRequestError(extractErrorMessage(error));
  }

  // Grade the RAW satellite result against the DRAFT's rules, exactly as
  // satellite ingest grades a stored check's.
  const graded = gradeSatelliteResult({
    status: reply.status,
    result: reply.result,
    entries: draft.collectors,
    collectorRegistry: deps.collectorRegistry,
  });
  return {
    ...graded.resultRecord,
    status: graded.status,
    latencyMs: reply.latencyMs ?? graded.resultRecord.latencyMs,
  };
}
