import type {
  AuthUser,
  RateLimiterService,
  RateLimitVerdict,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  isPushStrategy,
  type BaseStrategyConfig,
  type CollectorRegistry,
  type CollectorRunContext,
  type HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import { PUSH_SATELLITE_MESSAGE } from "./push-guards";
import { observationStrategy } from "./push-observation";
import { extractErrorMessage, type ResultEnvelope } from "@checkstack/common";
import {
  runToResultEnvelope,
  type CollectorConfigEntry,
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
import { checkTarget, envelopeCollectorsFor } from "./run-explanation";

// ─── Rate limit ──────────────────────────────────────────────────────────────

/** "Test now" runs a real probe: at most this many per user per window. */
export const TEST_NOW_LIMIT_PER_WINDOW = 10;
/** Fixed window of the per-user limit. */
export const TEST_NOW_WINDOW_MS = 60_000;

/**
 * Fixed-window, per-caller limiter on the platform rate limiter
 * (`coreServices.rateLimiter`): ONE atomic Postgres step per take, the same
 * primitive as the verification-code issue limits, so concurrent requests on
 * any number of pods never exceed the limit (a read-then-write on the cache
 * let a burst across pods all read the same count and pass). A storage error
 * fails CLOSED: the request errors instead of probing unmetered.
 */
export function createTestNowRateLimiter({
  rateLimiter,
  limit = TEST_NOW_LIMIT_PER_WINDOW,
  windowMs = TEST_NOW_WINDOW_MS,
}: {
  rateLimiter: Pick<RateLimiterService, "take">;
  limit?: number;
  windowMs?: number;
}) {
  return {
    async take({ key }: { key: string }): Promise<RateLimitVerdict> {
      return rateLimiter.take({ key: `test-now:${key}`, max: limit, windowMs });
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

/**
 * Cut the named multi-step collector entry down to the steps up to and
 * including `stepId` ("Run up to this step"). Entries whose collector has no
 * `limitToStep`, and every other entry, are returned untouched. Nothing is
 * persisted: the cut exists only for this draft run.
 */
export function applyUpToStep({
  collectors,
  upToStep,
  collectorRegistry,
}: {
  collectors: CollectorConfigEntry[];
  upToStep: { collectorEntryId: string; stepId: string } | undefined;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): CollectorConfigEntry[] {
  if (!upToStep) return collectors;
  return collectors.map((entry) => {
    if (entry.id !== upToStep.collectorEntryId) return entry;
    const registered = collectorRegistry.getCollector(entry.collectorId);
    const limit = registered?.collector.limitToStep;
    if (!limit) return entry;
    const config = limit.call(registered.collector, {
      config: entry.config,
      stepId: upToStep.stepId,
    });
    return { ...entry, config: config as Record<string, unknown> };
  });
}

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

  // A PUSH check is not probed: "Test now" grades the LAST ping the job sent,
  // through the same collectors and rules a recorded run uses.
  let coreStrategy = strategy;
  let observedAt: Date | undefined;
  if (isPushStrategy({ strategy })) {
    if (draft.satelliteId) throw new TestNowRequestError(PUSH_SATELLITE_MESSAGE);
    if (!draft.existingConfigurationId || !draft.system) {
      throw new TestNowRequestError(
        "Save the check and pick the system it monitors to test it: a push check is graded on the last ping that system's job sent.",
      );
    }
    const last = await strategy.loadLastObservation?.({
      configurationId: draft.existingConfigurationId,
      systemId: draft.system.id,
      environmentId: draft.environment?.id ?? null,
    });
    if (!last) {
      throw new TestNowRequestError(
        "No ping has arrived for this system yet. Call the check's URL from your job, then test again.",
      );
    }
    coreStrategy = observationStrategy({ strategy, observation: last.observation });
    observedAt = last.receivedAt;
  }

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
        strategy: coreStrategy,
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
  const target = await checkTarget({
    strategyId: draft.strategyId,
    config: draft.config,
    strategyRegistry: deps.registry,
  });
  return runToResultEnvelope({
    run: result,
    valuesAsReceived: true,
    ...(target ? { target } : {}),
    at: (observedAt ?? new Date()).toISOString(),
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
    collectors: await envelopeCollectorsFor({
      entries: draft.collectors,
      result,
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
    secretValues,
  });
  return {
    ...graded.resultRecord,
    status: graded.status,
    latencyMs: reply.latencyMs ?? graded.resultRecord.latencyMs,
  };
}
