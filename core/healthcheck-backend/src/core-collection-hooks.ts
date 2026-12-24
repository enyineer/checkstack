import { describeTransportFailure } from "@checkstack/backend-api";
import { type CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import {
  COLLECTOR_ERROR_KEY,
  gradeCheckItem,
  stripEphemeralFields,
  type CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import type {
  HealthCheckCollectionHooks,
  HealthCheckCollectionOutcome,
} from "@checkstack/healthcheck-execution";
import { secretEnvMappingSchema } from "@checkstack/secrets-common";
import type {
  InternalSecretsService,
  SecretResolverService,
} from "@checkstack/secrets-backend";
import { postProcessCollectorResult, runMessage } from "./collector-post-process";
import { inflateConfigSecrets } from "./config-secrets";

/**
 * The core's edges around the shared execution engine: DB-backed secret
 * resolution, migrate-on-read, and the rule / capture / ephemeral-strip
 * post-processing. Used by the scheduled run (queue executor) AND "Test now",
 * so a test grades exactly like the real run would.
 *
 * Every resolved secret value is added to `secretValues` so the caller masks
 * it out of the result.
 */
export function buildCoreCollectionHooks({
  configurationId,
  collectorRegistry,
  logger,
  secretResolver,
  internalSecrets,
  secretValues,
}: {
  /** Scope of the internal secret markers (the stored check's id). */
  configurationId: string;
  collectorRegistry: CollectorRegistry;
  logger: Logger;
  secretResolver?: Pick<SecretResolverService, "resolveForRun">;
  internalSecrets?: InternalSecretsService;
  secretValues: Set<string>;
}): HealthCheckCollectionHooks<CollectorConfigEntry> {
  return {
    getCollector: (entry) => collectorRegistry.getCollector(entry.collectorId),
    storageKeyOf: (entry) => entry.id,
    // A value a collector learns mid-run (an extracted token) is masked like a
    // resolved secret, from the stored result, capture and messages.
    registerSecretValue: (value) => {
      if (value.length > 0) secretValues.add(value);
    },
    resolveSecretEnv: async (entry) => {
      const declared = secretEnvMappingSchema.safeParse(
        (entry.config as { secretEnv?: unknown }).secretEnv,
      );
      if (
        secretResolver &&
        declared.success &&
        Object.keys(declared.data).length > 0
      ) {
        const resolved = await secretResolver.resolveForRun({
          secretEnv: declared.data,
        });
        for (const value of Object.values(resolved.env)) {
          secretValues.add(value);
        }
        return resolved.env;
      }
      return;
    },
    prepareCollectorConfig: async (entry, registered) => {
      // Inflate secret markers (memory-only) then migrate-on-read, so the
      // engine templates + executes the migrated, secret-resolved shape.
      let rawCollectorConfig = entry.config;
      if (internalSecrets && secretResolver) {
        const inflated = await inflateConfigSecrets({
          configurationId,
          scope: { kind: "collector", entryId: entry.id },
          schema: registered.collector.config.schema,
          config: entry.config,
          deps: { internalSecrets, secretResolver },
        });
        rawCollectorConfig = inflated.config;
        for (const value of inflated.values) {
          secretValues.add(value);
        }
      }
      // Deliberate erase AFTER a parse: the registry holds collectors with
      // their config generic erased (`unknown`), and `parseStoredAssumingV1`
      // just validated `rawCollectorConfig` against this collector's own
      // versioned schema, which is an object schema for every collector. The
      // cast only restores the record shape the engine templates; it does not
      // skip validation.
      const parsed = await registered.collector.config.parseStoredAssumingV1({
        rawData: rawCollectorConfig,
        onBoundViolation: ({ paths }) =>
          logger.debug(
            `Health check collector "${entry.collectorId}" config is above a newer limit at: ${paths.join(", ")}. Its values keep working as stored.`,
          ),
      });
      return parsed as Record<string, unknown>;
    },
    mapResult: ({ entry, registered, collectorResult }) => {
      const collectorError = collectorResult.error;
      // The ONE item grading (shared with satellite ingest and Test now): a
      // collector `error` means the probe could not complete - unhealthy,
      // rules are not evaluated.
      const grade = gradeCheckItem({
        collectorError: collectorError || undefined,
        hasResult: Boolean(collectorResult.result),
        gradeRules: () => {
          // The registry erases each collector's TResult generic; a
          // collector's result is its `result.schema` object, never a
          // primitive. Rules and capture read it field by field.
          return postProcessCollectorResult({
            entry,
            registered,
            result: collectorResult.result as Record<string, unknown>,
            // Filled by `resolveSecretEnv` / `prepareCollectorConfig` (and the
            // caller's strategy inflation) BEFORE the collector ran.
            secretValues,
          });
        },
      });
      if (!grade.rules) {
        const partial = collectorResult.result
          ? stripEphemeralFields(
              collectorResult.result as Record<string, unknown>,
              registered.collector.result.schema,
            )
          : {};
        return {
          storageKey: entry.id,
          success: false,
          verdict: grade.verdict,
          error: grade.failureMessage,
          storedResult: {
            ...partial,
            _collectorId: entry.collectorId,
            [COLLECTOR_ERROR_KEY]: collectorError,
            _transport: describeTransportFailure(
              new Error(grade.failureMessage ?? "no result"),
            ),
          },
        };
      }
      const processed = grade.rules;
      if (processed.failureMessage) {
        logger.debug(
          `Collector ${entry.id} rules failed (${processed.verdict}): ${processed.failureMessage}`,
        );
      }
      return {
        storageKey: entry.id,
        success: grade.verdict === "healthy",
        verdict: grade.verdict,
        error: processed.failureMessage,
        storedResult: processed.stored,
      };
    },
    mapError: ({ entry, error }) => {
      const errorStr = extractErrorMessage(error);
      logger.debug(`Collector ${entry.id} failed: ${errorStr}`);
      return {
        storageKey: entry.id,
        success: false,
        verdict: "unhealthy",
        error: errorStr,
        storedResult: {
          _collectorId: entry.collectorId,
          _assertionFailed: undefined,
          [COLLECTOR_ERROR_KEY]: errorStr,
          _transport: describeTransportFailure(error),
        },
      };
    },
  };
}

/**
 * The run result of an ABORTED collection (the client could not be built, or
 * the hard timeout fired): a transport failure, unhealthy, with its stage.
 */
export function abortedRunResult({
  outcome,
  maskText,
}: {
  outcome: HealthCheckCollectionOutcome;
  maskText: (text: string) => string;
}) {
  const finalError =
    outcome.errorMessage === undefined
      ? undefined
      : maskText(outcome.errorMessage);
  return {
    status: "unhealthy" as const,
    latencyMs: outcome.latencyMs,
    message: finalError,
    metadata: {
      connected: outcome.connected,
      error: finalError,
      transport: {
        ...describeTransportFailure(outcome.abortError),
        ...(outcome.target === undefined ? {} : { target: maskText(outcome.target) }),
        ...(finalError === undefined ? {} : { message: finalError }),
      },
    },
  };
}

/** The (unmasked) run result of a COMPLETED collection. */
export function completedRunResult({
  outcome,
}: {
  outcome: HealthCheckCollectionOutcome;
}) {
  const status = outcome.verdict;
  const timings = outcome.clientTimings;
  return {
    status,
    latencyMs: outcome.latencyMs,
    message: runMessage({
      verdict: status,
      errorMessage: outcome.errorMessage,
      latencyMs: outcome.latencyMs,
    }),
    metadata: {
      connected: true,
      connectionTimeMs: outcome.connectionTimeMs,
      ...(timings ? { timings } : {}),
      collectors: outcome.collectorResults,
    },
  };
}
