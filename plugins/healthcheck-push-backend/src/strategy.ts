import type { z } from "zod";
import { Versioned } from "@checkstack/common";
import {
  HealthCheckStrategyBase,
  VersionedAggregated,
  aggregatedRate,
  mergeRate,
  type ConnectedClient,
  type HealthCheckConnectParams,
  type HealthCheckMergeResultParams,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  StrategyCategory,
  healthResultBoolean,
  healthResultSchema,
  healthResultString,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { pushConfigSchema, type PushConfig } from "./config";
import { expectedGapSeconds } from "./schedule";
import { pushObservationSchema, type PushObservation } from "./observation";
import { pushTransportPlugin, type PushTransportClient } from "./transport-client";

// ============================================================================
// RESULT
// ============================================================================

/**
 * Per-run result: whether the expected call arrived. A synthesized missed run
 * has `connected: false` and the reason in `error`.
 */
const pushResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Call received",
    "x-chart-true-label": "received",
    "x-chart-false-label": "missed",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 5,
    "x-chart-good-direction": "up",
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type PushResult = z.infer<typeof pushResultSchema>;

const pushAggregatedFields = {
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Calls received",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 10,
  }),
};

type PushAggregatedResult = InferAggregatedResult<typeof pushAggregatedFields>;

/** Looks up the last stored observation of a slice (the endpoint row). */
export type LoadLastObservation = (args: {
  configurationId: string;
  systemId: string;
  environmentId: string | null;
}) => Promise<{ observation: PushObservation; receivedAt: Date } | undefined>;

/**
 * The push strategy. `execution: "push"` makes the platform skip it everywhere
 * a pull strategy is probed (executor, schedule reconciler, adaptive timeouts,
 * slow-check classifier, satellite assignment); this plugin records its runs
 * through the health-check run recorder instead.
 */
export class PushHealthCheckStrategy extends HealthCheckStrategyBase<
  PushConfig,
  PushTransportClient,
  PushResult,
  typeof pushAggregatedFields
> {
  id = "push";
  transport = pushTransportPlugin;
  label = "Push (cron and job monitor)";
  description =
    "Your job calls Checkstack when it runs. A missed call takes the check down.";
  category = StrategyCategory.INFRASTRUCTURE;
  connectionIsTheCheck = false;
  example = "the status a job reports";
  capabilities = { execution: "push" as const, satellite: false, egress: false };
  // One run is one execution of the job, often the only one of the day. A
  // failed or missed one is the outage itself, not a blip to wait out.
  defaultStateThresholds: StateThresholds = {
    mode: "consecutive",
    degraded: { minFailureCount: 1 },
    unhealthy: { minFailureCount: 1 },
  };
  setupInstructions =
    "Save the check, assign it to a system, then open that system's settings in this editor to create the ping URL. The URL is shown once.";

  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "cron-job",
      label: "Cron job or scheduled task",
      description: "Alert when a scheduled job does not call in or reports a failure.",
      icon: "Clock",
      collectors: [{ collectorId: "healthcheck-push.ping" }],
    },
  ];

  config: Versioned<PushConfig> = new Versioned({
    version: 1,
    schema: pushConfigSchema,
  });

  result: Versioned<PushResult> = new Versioned({
    version: 1,
    schema: pushResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: pushAggregatedFields,
  });

  private readonly lastObservationLoader: LoadLastObservation;

  constructor({ loadLast }: { loadLast: LoadLastObservation }) {
    super();
    this.lastObservationLoader = loadLast;
  }

  /** A push check has nothing to connect to; the platform never calls this. */
  protected connect(
    _params: HealthCheckConnectParams<PushConfig>,
  ): Promise<ConnectedClient<PushTransportClient>> {
    return Promise.reject(
      new Error(
        "A push check is not probed: the job calls Checkstack. Nothing to connect to.",
      ),
    );
  }

  /** The client collectors read: the one observation a ping produced. */
  createObservationClient = (
    observation: unknown,
  ): ConnectedClient<PushTransportClient> => {
    const parsed = pushObservationSchema.parse(observation);
    return {
      client: { exec: async () => parsed },
      close: async () => {},
    };
  };

  /** The gap between two expected calls, stored as the check's interval. */
  expectedIntervalSeconds = (config: unknown): number | undefined => {
    const parsed = pushConfigSchema.safeParse(config);
    return parsed.success ? expectedGapSeconds({ config: parsed.data }) : undefined;
  };

  /** "Test now" grades the last ping instead of probing. */
  loadLastObservation = (args: {
    configurationId: string;
    systemId: string;
    environmentId: string | null;
  }): Promise<{ observation: unknown; receivedAt: Date } | undefined> =>
    this.lastObservationLoader(args);

  mergeResult({
    existing,
    run,
  }: HealthCheckMergeResultParams<PushAggregatedResult, PushResult>): PushAggregatedResult {
    const forRun: HealthCheckRunForAggregation<PushResult> = run;
    return {
      successRate: mergeRate({
        existing: existing?.successRate,
        success: forRun.metadata?.connected,
      }),
    };
  }
}
