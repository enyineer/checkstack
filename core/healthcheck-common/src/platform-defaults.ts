/**
 * The built-in defaults a health check falls back to when neither the check
 * nor one of its systems sets its own: run-data retention and the failed-run
 * thresholds. They are constants (not stored settings), so Settings > Health
 * checks shows them read-only. One wording for that page and the editor.
 */
import { describeThresholds } from "./draft-summary";
import {
  DEFAULT_RETENTION_CONFIG,
  DEFAULT_STATE_THRESHOLDS,
  type RetentionConfig,
} from "./schemas-assignment";

const days = (count: number): string => `${count} day${count === 1 ? "" : "s"}`;

/** "Every run for 7 days, hourly summaries for 30 days, daily summaries for 365 days". */
export function describeRetention({ retention }: { retention: RetentionConfig }): string {
  return `Every run for ${days(retention.rawRetentionDays)}, hourly summaries for ${days(
    retention.hourlyRetentionDays,
  )}, daily summaries for ${days(retention.dailyRetentionDays)}`;
}

/** One read-only built-in default, as Settings > Health checks lists it. */
export interface BuiltInDefaultLine {
  id: "thresholds" | "retention";
  label: string;
  value: string;
  /** Where a check sets its own value instead. */
  whereToChange: string;
}

/** The built-in defaults every check uses unless it sets its own. */
export function builtInHealthCheckDefaults(): BuiltInDefaultLine[] {
  return [
    {
      id: "thresholds",
      label: "Status changes",
      value: describeThresholds({ thresholds: DEFAULT_STATE_THRESHOLDS, intervalSeconds: 0 }),
      whereToChange: "A check sets its own under Alerting in the check editor.",
    },
    {
      id: "retention",
      label: "Run history",
      value: describeRetention({ retention: DEFAULT_RETENTION_CONFIG }),
      whereToChange: "A check sets its own under More in the check editor.",
    },
  ];
}
