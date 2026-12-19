import type { DurationLiteral, DurationStorage } from "@checkstack/common";

/**
 * How the automation editor edits a duration: the unit the definition
 * ALREADY stores it in (`storedAs`, never migrated), the bounds the schema
 * enforces, and the quick picks. Spread into `DurationInput` from
 * `@checkstack/ui`; `duration-fields.test.ts` proves every entry agrees with
 * the bounds of the schema field it edits.
 */
export interface AutomationDurationField {
  storedAs: DurationStorage;
  min: DurationLiteral;
  max: DurationLiteral;
  presets: readonly DurationLiteral[];
}

export const AUTOMATION_DURATION_FIELDS = {
  /** A trigger's, condition's or outcome's `for:` dwell (`{ seconds | minutes | hours }`). */
  dwell: {
    storedAs: "object",
    min: "1s",
    max: "30d",
    presets: ["1m", "5m", "15m", "30m", "1h"],
  },
  /** A `delay` step's fixed duration (`delay.seconds`). */
  delay: {
    storedAs: "s",
    min: "0s",
    max: "24h",
    presets: ["10s", "30s", "1m", "5m", "15m"],
  },
  /** `wait_for_trigger.timeout_seconds` and `wait_until.timeout_seconds`. */
  waitTimeout: {
    storedAs: "s",
    min: "1s",
    max: "30d",
    presets: ["5m", "30m", "1h", "24h"],
  },
  /** A trigger's windowed-count gate (`window.minutes`). */
  window: {
    storedAs: "min",
    min: "1m",
    max: "24h",
    presets: ["5m", "15m", "1h"],
  },
} as const satisfies Record<string, AutomationDurationField>;
