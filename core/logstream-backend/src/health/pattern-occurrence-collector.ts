import { z } from "zod";
import {
  MAX_RESOURCE_ID_CHARS,
  field,
  defineCollectorResult,
} from "@checkstack/common";
/**
 * `pattern-occurrence` collector: assert on a single Drain pattern's activity
 * within a window - e.g. `occurrenceCount >= 3` for a known error template, or
 * `minutesSinceLastSeen > 60` to notice a pattern going quiet.
 *
 * The pattern need not have occurred yet: a user-authored pattern
 * (`logstream.createPattern`, or New pattern in the Patterns tab) exists from
 * the moment it is defined, so a check can watch for a message you hope never
 * to see. Such a pattern reads `occurrenceCount: 0` until its first line.
 *
 * Collector rule: a read failure throws (transport failure); a zero count / an
 * unseen pattern are metrics assertions decide on.
 */

import { Versioned, configString } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  mergeAverage,
  mergeMinMax,
  quoteInstanceValue,
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  type CollectorRunContext,
  type CollectorConfigIssue,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultSchema,
  computeWindowBounds,
  MIN_WINDOW_SECONDS,
} from "@checkstack/healthcheck-common";
import {
  LOGSTREAM_PATTERN_OPTIONS_RESOLVER,
  PATTERN_OCCURRENCE_COLLECTOR_ID,
} from "@checkstack/logstream-common";
import {
  logstreamTransportPlugin,
  type LogStreamHealthClient,
} from "./strategy";
import type { PatternAlertCounter } from "./pattern-alerts";
import type { ResolvePatternTemplates } from "./pattern-templates";
import { buildPatternOccurrence, patternEvidence } from "./window";

export { PATTERN_OCCURRENCE_COLLECTOR_ID } from "@checkstack/logstream-common";

// ============================================================================
// CONFIG
// ============================================================================

const patternOccurrenceConfigSchema = z.object({
  patternId: configString({
    "x-options-resolver": LOGSTREAM_PATTERN_OPTIONS_RESOLVER.id,
  })
    .min(1)
    .max(MAX_RESOURCE_ID_CHARS)
    .describe(
      "The log pattern (Drain template) to count. Select the log stream " +
        "under General first - this list offers that stream's patterns, " +
        "custom ones first. To alert on a message that has not happened yet " +
        "(e.g. a circuit-breaker or out-of-memory line), define it first: open " +
        "the stream's Patterns tab, choose New pattern and paste a sample line. " +
        "It then appears here as (custom, not seen yet) and counts from the " +
        "first matching line. Add the assertion occurrenceCount equals 0 so " +
        "the check turns unhealthy when the message appears.",
    ),
  // Stored in seconds (unchanged); edited as a duration. The 1m minimum is
  // MIN_WINDOW_SECONDS and the 24h maximum the window cap.
  windowSeconds: field
    .duration({
      label: "Window",
      description:
        "Window to evaluate, in seconds (floored to whole minutes; min 60). Defaults to the check interval.",
      storedAs: "s",
      presets: ["5m", "15m", "1h", "24h"],
      min: "1m",
      max: "24h",
    })
    .int()
    .optional(),
});

export type PatternOccurrenceConfig = z.infer<
  typeof patternOccurrenceConfigSchema
>;

// ============================================================================
// RESULT
// ============================================================================

const patternOccurrenceResultSchema = healthResultSchema({
  occurrenceCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Occurrences",
    "x-chart-priority": 10,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 3,
  }).describe(
    "Times this pattern matched a line over the evaluation window (0 when it did not occur).",
  ),
  minutesSinceLastSeen: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Minutes since last seen",
    "x-chart-unit": "min",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }).describe(
    "Whole minutes since this pattern last matched a line; counts from stream " +
      "creation when the pattern has never been seen, so an assertion like " +
      "`minutesSinceLastSeen > 60` (pattern went quiet) is meaningful from creation.",
  ),
  // Evidence for a failed run: WHICH pattern, and the line it last matched.
  // Optional, so runs stored before these fields still parse.
  pattern: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Pattern",
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe("The pattern's template, `<*>` marking each variable part."),
  lastMatchedLine: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Latest matching line",
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "The latest log line the pattern matched (credentials redacted, at most " +
        "500 characters). Absent while the pattern has never matched.",
    ),
  lastMatchedAt: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Last matched at",
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe("When the pattern last matched a line (ISO 8601). Absent while it never did."),
});

export type PatternOccurrenceResultShape = z.infer<
  typeof patternOccurrenceResultSchema
>;

// ============================================================================
// AGGREGATION
// ============================================================================

const patternOccurrenceAggregatedFields = {
  avgOccurrenceCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg occurrences",
    "x-chart-priority": 10,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 3,
  }),
  minutesSinceLastSeen: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Minutes since last seen",
    "x-chart-unit": "min",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
};

export type PatternOccurrenceAggregatedResult = InferAggregatedResult<
  typeof patternOccurrenceAggregatedFields
>;

// ============================================================================
// COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const patternOccurrenceResultContract = defineCollectorResult({
  schema: patternOccurrenceResultSchema,
  assertable: {
    occurrenceCount: { label: "Occurrences", symptom: "occurred an unexpected number of times", kind: "number" },
    minutesSinceLastSeen: { label: "Time since last seen", symptom: "has not been seen recently", kind: "duration", unit: "min" },
    pattern: { label: "Pattern", symptom: "had an unexpected pattern", kind: "string" },
    lastMatchedLine: { label: "Latest matching line", symptom: "matched an unexpected line", kind: "string" },
    lastMatchedAt: { label: "Last matched at", symptom: "matched at an unexpected time", kind: "string" },
  },
});

export class PatternOccurrenceCollector
  implements
    CollectorStrategy<
      LogStreamHealthClient,
      PatternOccurrenceConfig,
      PatternOccurrenceResultShape,
      typeof patternOccurrenceAggregatedFields
    >
{
  id = PATTERN_OCCURRENCE_COLLECTOR_ID;
  label = "Pattern occurrence";
  instanceNoun = { singular: "pattern", plural: "patterns" };
  description =
    "Count occurrences of one log pattern over a window. The " +
    "pattern can be a custom one defined before it has ever occurred.";

  supportedPlugins = [logstreamTransportPlugin];
  allowMultiple = true;

  config = new Versioned({ version: 1, schema: patternOccurrenceConfigSchema });
  result = new Versioned({ version: 1, schema: patternOccurrenceResultSchema });
  resultContract = patternOccurrenceResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: patternOccurrenceAggregatedFields,
  });

  /**
   * @param now - injectable clock.
   * @param countAlerts - counts the health checks already alerting on a
   *   pattern; without it the duplicate guard is off (tests, no RPC client).
   */
  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly countAlerts?: PatternAlertCounter,
    /** Batch-resolves a pattern id to its template (old-run naming). */
    private readonly resolvePatternTemplates?: ResolvePatternTemplates,
  ) {}

  /**
   * One alert per pattern: a second `pattern-occurrence` check on the same
   * pattern of the same stream is a duplicate. Reported by
   * `validateConfiguration` and enforced on create.
   */
  /** One alert per (stream, pattern): the key the create/update lock uses. */
  duplicateKey({
    config,
    strategyConfig,
  }: {
    config: PatternOccurrenceConfig;
    strategyConfig: Record<string, unknown>;
  }): string | undefined {
    const streamId = strategyConfig.streamId;
    return typeof streamId === "string"
      ? `${streamId}:${config.patternId}`
      : undefined;
  }

  async checkDuplicate({
    config,
    strategyConfig,
    existingConfigurationId,
  }: {
    config: PatternOccurrenceConfig;
    strategyConfig: Record<string, unknown>;
    existingConfigurationId?: string;
  }): Promise<CollectorConfigIssue | undefined> {
    const streamId = strategyConfig.streamId;
    if (!this.countAlerts || typeof streamId !== "string") return undefined;
    const existing = await this.countAlerts({
      streamId,
      patternId: config.patternId,
      excludeConfigurationId: existingConfigurationId,
    });
    return existing > 0
      ? {
          path: ["patternId"],
          message:
            "An alert for this pattern already exists. Open it from the pattern's Alerts list instead of creating another.",
        }
      : undefined;
  }

  async execute({
    config,
    client,
    runContext,
  }: {
    config: PatternOccurrenceConfig;
    client: LogStreamHealthClient;
    pluginId: string;
    runContext?: CollectorRunContext;
  }): Promise<CollectorResult<PatternOccurrenceResultShape>> {
    const now = this.now();
    const intervalSeconds =
      runContext?.check.intervalSeconds ?? MIN_WINDOW_SECONDS;
    const { from, readTo } = computeWindowBounds({
      now,
      windowSeconds: config.windowSeconds,
      intervalSeconds,
    });

    const { reader } = client;
    // Include the in-progress minute (`readTo`) so a pattern burst seconds into
    // the current minute counts immediately (see WindowBounds).
    const [occurrenceCount, detail] = await Promise.all([
      reader.readPatternOccurrence({
        patternId: config.patternId,
        from,
        to: readTo,
      }),
      reader.readPatternDetail({ patternId: config.patternId }),
    ]);

    const result = {
      ...buildPatternOccurrence({
        occurrenceCount,
        now,
        lastSeenAt: detail?.lastSeenAt ?? null,
        streamCreatedAt: reader.streamCreatedAt,
      }),
      ...patternEvidence({ detail }),
    };

    return { result };
  }

  /**
   * `“Player <*> was kicked” pattern`, from the template the run read. An old
   * run whose result lacks `pattern` falls back to the CURRENT config's
   * template ({@link resolveInstanceText}).
   */
  describeInstance({
    result,
    instanceText,
  }: {
    config: PatternOccurrenceConfig | undefined;
    result: PatternOccurrenceResultShape | undefined;
    instanceText?: string;
  }): string | undefined {
    const quoted = quoteInstanceValue({
      value: result?.pattern ?? instanceText,
      max: 64,
    });
    return quoted ? `${quoted} pattern` : undefined;
  }

  /**
   * The CURRENT config's pattern template per instance, resolved in ONE batch
   * (see {@link ResolvePatternTemplates}), so an old run reads by its real
   * pattern instead of "Pattern occurrence #2".
   */
  async resolveInstanceText({
    configs,
  }: {
    configs: ReadonlyArray<PatternOccurrenceConfig | undefined>;
  }): Promise<ReadonlyArray<string | undefined>> {
    const ids = configs.flatMap((config) => (config?.patternId ? [config.patternId] : []));
    const templates = this.resolvePatternTemplates
      ? await this.resolvePatternTemplates(ids)
      : new Map<string, string>();
    return configs.map((config) =>
      config ? templates.get(config.patternId) : undefined,
    );
  }

  mergeResult(
    { existing, run: newRun }: { existing: PatternOccurrenceAggregatedResult | undefined; run: HealthCheckRunForAggregation<PatternOccurrenceResultShape> },
  ): PatternOccurrenceAggregatedResult {
    const m = newRun.metadata;
    return {
      avgOccurrenceCount: mergeAverage(
        { existing: existing?.avgOccurrenceCount, value: m?.occurrenceCount },
      ),
      minutesSinceLastSeen: mergeMinMax(
        { existing: existing?.minutesSinceLastSeen, value: m?.minutesSinceLastSeen },
      ),
    };
  }
}
