import { z } from "zod";
import {
  LOGSTREAM_STRATEGY_ID,
  PATTERN_OCCURRENCE_COLLECTOR_ID,
} from "./health-resolvers";
import { pluginMetadata } from "./plugin-metadata";
import { LogStreamIdSchema, LogPatternIdSchema } from "./ids";

/**
 * Log-pattern alerts: a health check on the `logstream` strategy with a
 * `pattern-occurrence` collector watching ONE pattern. These helpers are the
 * single definition of "this check alerts on that pattern", shared by the
 * backend lookup, the duplicate guard and the tests.
 */

/** Fully-qualified ids, as the health-check registry knows them. */
export const LOGSTREAM_QUALIFIED_STRATEGY_ID = `${pluginMetadata.pluginId}.${LOGSTREAM_STRATEGY_ID}`;
export const PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID = `${pluginMetadata.pluginId}.${PATTERN_OCCURRENCE_COLLECTOR_ID}`;

/** Input of `logstream.listPatternAlerts`. */
export const ListPatternAlertsSchema = z.object({
  streamId: LogStreamIdSchema,
  patternId: LogPatternIdSchema,
});
export type ListPatternAlertsInput = z.infer<typeof ListPatternAlertsSchema>;

/** One existing alert (a health check) on a pattern. */
export const PatternAlertSchema = z.object({
  /** The health check configuration id. */
  id: z.string(),
  name: z.string(),
});
export type PatternAlert = z.infer<typeof PatternAlertSchema>;

export const ListPatternAlertsResultSchema = z.object({
  alerts: z.array(PatternAlertSchema),
});
export type ListPatternAlertsResult = z.infer<
  typeof ListPatternAlertsResultSchema
>;

/** The slice of a health-check configuration the lookup reads. */
export interface PatternAlertCandidate {
  id: string;
  name: string;
  strategyId: string;
  config: Record<string, unknown>;
  collectors?: Array<{
    collectorId: string;
    config: Record<string, unknown>;
  }>;
}

/**
 * Whether a strategy config + collector list describe an alert on this
 * pattern of this stream: the logstream strategy bound to the stream, with a
 * pattern-occurrence collector on the pattern.
 */
export function watchesPattern({
  strategyId,
  strategyConfig,
  collectors,
  streamId,
  patternId,
}: {
  strategyId: string;
  strategyConfig: Record<string, unknown>;
  collectors: ReadonlyArray<{
    collectorId: string;
    config: Record<string, unknown>;
  }>;
  streamId: string;
  patternId: string;
}): boolean {
  return (
    strategyId === LOGSTREAM_QUALIFIED_STRATEGY_ID &&
    strategyConfig.streamId === streamId &&
    collectors.some(
      (collector) =>
        collector.collectorId === PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID &&
        collector.config.patternId === patternId,
    )
  );
}

/** Existing checks that already alert on this pattern in this stream. */
export function findPatternAlerts<T extends PatternAlertCandidate>({
  configurations,
  streamId,
  patternId,
}: {
  configurations: readonly T[];
  streamId: string;
  patternId: string;
}): T[] {
  return configurations.filter((check) =>
    watchesPattern({
      strategyId: check.strategyId,
      strategyConfig: check.config,
      collectors: check.collectors ?? [],
      streamId,
      patternId,
    }),
  );
}
