import { legacyInputFields, legacyOutput, type LegacyApi } from "@checkstack/backend-api";
import {
  MAX_RECOVERY_SECONDS,
  MIN_RECOVERY_SECONDS,
} from "@checkstack/healthcheck-common";
import { z } from "zod";

const fields = { configId: "configurationId" };

const historySchema = z
  .object({ buckets: z.array(z.object({ bucketIntervalSeconds: z.number() }).loose()) })
  .loose();

/** Buckets named their size; it follows from the interval. */
function withBucketSize(output: unknown): unknown {
  const history = historySchema.parse(output);
  return {
    ...history,
    buckets: history.buckets.map((bucket) => ({
      ...bucket,
      bucketSize: bucket.bucketIntervalSeconds >= 86_400 ? "daily" : "hourly",
    })),
  };
}

const consecutiveSchema = z
  .object({
    mode: z.literal("consecutive"),
    healthy: z.object({ minSuccessCount: z.number().int().min(1).default(1) }).optional(),
  })
  .loose();

/**
 * 0.x called a check healthy after N good runs; it recovers after a time now.
 * The same rule as the upgrade of stored assignments (migration 0025): N - 1
 * intervals, and N = 1 is the automatic recovery time.
 */
function withRecoveryTime({
  assignment,
  intervalSeconds,
}: {
  assignment: Record<string, unknown>;
  intervalSeconds: number;
}): Record<string, unknown> {
  const thresholds = consecutiveSchema.safeParse(assignment.stateThresholds);
  if (!thresholds.success || !thresholds.data.healthy) return assignment;
  const { healthy, ...stateThresholds } = thresholds.data;
  const runs = healthy.minSuccessCount - 1;
  return {
    ...(runs > 0
      ? {
          recoverySeconds: Math.min(
            MAX_RECOVERY_SECONDS,
            Math.max(MIN_RECOVERY_SECONDS, runs * intervalSeconds),
          ),
        }
      : {}),
    ...assignment,
    stateThresholds,
  };
}

/** Assignments said how many good runs they wanted; every one reads as the default. */
function withHealthyThreshold(assignment: Record<string, unknown>): Record<string, unknown> {
  const thresholds = consecutiveSchema.safeParse(assignment.stateThresholds);
  return thresholds.success
    ? {
        ...assignment,
        stateThresholds: { healthy: { minSuccessCount: 1 }, ...thresholds.data },
      }
    : assignment;
}

const recordSchema = z.record(z.string(), z.unknown());

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getConfigurationAssignments: legacyInputFields({ to: "getConfigurationAssignments", fields }),
  disassociateSystem: legacyInputFields({ to: "disassociateSystem", fields }),
  resolveEnqueueEnvironments: legacyInputFields({ to: "resolveEnqueueEnvironments", fields }),
  associateSystem: async ({ input, call }) => {
    const { systemId, body } = z
      .object({ systemId: z.string(), body: z.object({ configurationId: z.string() }).loose() })
      .parse(input);
    const needsInterval = consecutiveSchema.safeParse(body.stateThresholds).data?.healthy;
    const intervalSeconds = needsInterval
      ? z.object({ intervalSeconds: z.number() }).loose().parse(
          await call({ procedure: "getConfiguration", input: { id: body.configurationId } }),
        ).intervalSeconds
      : 0;
    return call({
      procedure: "associateSystem",
      input: { systemId, body: withRecoveryTime({ assignment: body, intervalSeconds }) },
    });
  },
  createAndAssign: ({ input, call }) => {
    const request = z
      .object({ configuration: z.object({ intervalSeconds: z.number() }).loose() })
      .loose()
      .parse(input);
    return call({
      procedure: "createAndAssign",
      input: withRecoveryTime({
        assignment: request,
        intervalSeconds: request.configuration.intervalSeconds,
      }),
    });
  },
  getSystemAssociations: legacyOutput({
    to: "getSystemAssociations",
    add: (output) => z.array(recordSchema).parse(output).map((row) => withHealthyThreshold(row)),
  }),
  getSystemHealthOverview: legacyOutput({
    to: "getSystemHealthOverview",
    add: (output) => {
      const overview = z.object({ checks: z.array(recordSchema) }).loose().parse(output);
      return { ...overview, checks: overview.checks.map((row) => withHealthyThreshold(row)) };
    },
  }),
  getAggregatedHistory: legacyOutput({ to: "getAggregatedHistory", add: withBucketSize }),
  getDetailedAggregatedHistory: legacyOutput({
    to: "getDetailedAggregatedHistory",
    add: withBucketSize,
  }),
};
