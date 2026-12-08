import type { CreateHealthCheckConfiguration } from "@checkstack/healthcheck-common";
import {
  LOGSTREAM_STRATEGY_ID,
  PATTERN_OCCURRENCE_COLLECTOR_ID,
  pluginMetadata,
  type LogPattern,
  type SeverityBand,
} from "@checkstack/logstream-common";

/**
 * Pure logic of "Alert when this pattern appears". The alert IS a health check
 * on the `logstream` strategy with a `pattern-occurrence` collector (the
 * mechanism the `logstream.log-pattern-alerts` AI guidance describes), so the
 * UI and an agent create the very same object. An assertion is a HEALTH
 * condition: the check turns unhealthy when it fails, so "alert when the
 * pattern appears" asserts `occurrenceCount equals 0` (or `lessThan N`).
 */

/** Fully-qualified ids, as the health-check registry knows them. */
export const LOGSTREAM_QUALIFIED_STRATEGY_ID = `${pluginMetadata.pluginId}.${LOGSTREAM_STRATEGY_ID}`;
export const PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID = `${pluginMetadata.pluginId}.${PATTERN_OCCURRENCE_COLLECTOR_ID}`;

/** Longest window offered: one day (the check runs once per window). */
export const MAX_WINDOW_MINUTES = 1440;
const MAX_NAME_TEMPLATE_CHARS = 60;

export interface AlertDefaults {
  /** Lines of the pattern within one window that trigger the alert. */
  threshold: number;
  windowMinutes: number;
}

/**
 * A sensible starting point from the pattern's severity: any error or fatal
 * line is worth an alert, warnings tolerate a few, and chatty levels a few more.
 */
export function suggestAlertDefaults({
  band,
}: {
  band: SeverityBand;
}): AlertDefaults {
  if (band === "error" || band === "fatal") {
    return { threshold: 1, windowMinutes: 5 };
  }
  if (band === "warn") return { threshold: 5, windowMinutes: 5 };
  return { threshold: 10, windowMinutes: 5 };
}

export interface AlertFormErrors {
  threshold?: string;
  windowMinutes?: string;
  systemId?: string;
}

/** Every problem with the form at once (empty object = valid). */
export function validateAlertForm({
  threshold,
  windowMinutes,
  systemId,
}: {
  threshold: number;
  windowMinutes: number;
  systemId: string;
}): AlertFormErrors {
  const errors: AlertFormErrors = {};
  if (!Number.isInteger(threshold) || threshold < 1) {
    errors.threshold = "Enter a whole number of 1 or more.";
  }
  if (
    !Number.isInteger(windowMinutes) ||
    windowMinutes < 1 ||
    windowMinutes > MAX_WINDOW_MINUTES
  ) {
    errors.windowMinutes = `Enter a whole number of minutes between 1 and ${MAX_WINDOW_MINUTES}.`;
  }
  if (systemId.length === 0) {
    errors.systemId = "Choose the system this alert belongs to.";
  }
  return errors;
}

function truncateTemplate({ template }: { template: string }): string {
  const oneLine = template.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > MAX_NAME_TEMPLATE_CHARS
    ? `${oneLine.slice(0, MAX_NAME_TEMPLATE_CHARS)}...`
    : oneLine;
}

/**
 * The health-check configuration for an alert on one pattern. The check runs
 * once per window (interval = window), so consecutive windows do not overlap.
 * `collectorEntryId` is injected so this stays pure (the caller passes a UUID).
 */
export function buildPatternAlertDraft({
  pattern,
  streamName,
  threshold,
  windowMinutes,
  collectorEntryId,
}: {
  pattern: Pick<LogPattern, "id" | "streamId" | "template">;
  streamName: string;
  threshold: number;
  windowMinutes: number;
  collectorEntryId: string;
}): CreateHealthCheckConfiguration {
  const windowSeconds = windowMinutes * 60;
  return {
    name: `Log alert: ${truncateTemplate({ template: pattern.template })} (${streamName})`,
    strategyId: LOGSTREAM_QUALIFIED_STRATEGY_ID,
    config: { streamId: pattern.streamId },
    intervalSeconds: windowSeconds,
    collectors: [
      {
        id: collectorEntryId,
        collectorId: PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
        config: { patternId: pattern.id, windowSeconds },
        assertions: [
          threshold === 1
            ? { field: "occurrenceCount", operator: "equals", value: 0 }
            : {
                field: "occurrenceCount",
                operator: "lessThan",
                value: threshold,
              },
        ],
      },
    ],
  };
}

function minutesPhrase({ minutes }: { minutes: number }): string {
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}

/** One-line readable summary of the alert for the confirm step. */
export function describePatternAlert({
  threshold,
  windowMinutes,
}: {
  threshold: number;
  windowMinutes: number;
}): string {
  const count =
    threshold === 1 ? "at least once" : `${threshold} or more times`;
  const every =
    windowMinutes === 1 ? "every minute" : `every ${windowMinutes} minutes`;
  return `Unhealthy when this pattern appears ${count} in ${minutesPhrase({ minutes: windowMinutes })}. Checked ${every}.`;
}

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

/** Existing checks that already watch this pattern in this stream. */
export function findPatternAlerts<T extends PatternAlertCandidate>({
  configurations,
  streamId,
  patternId,
}: {
  configurations: readonly T[];
  streamId: string;
  patternId: string;
}): T[] {
  return configurations.filter(
    (check) =>
      check.strategyId === LOGSTREAM_QUALIFIED_STRATEGY_ID &&
      check.config.streamId === streamId &&
      (check.collectors ?? []).some(
        (collector) =>
          collector.collectorId === PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID &&
          collector.config.patternId === patternId,
      ),
  );
}
