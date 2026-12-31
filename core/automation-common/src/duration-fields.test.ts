import { describe, expect, test } from "bun:test";
import {
  DURATION_UNIT_MS,
  msToStoredDuration,
  parseDurationLiteral,
  type DurationStorage,
} from "@checkstack/common";
import { AUTOMATION_DURATION_FIELDS } from "./duration-fields";
import {
  DelayActionSchema,
  DurationSchema,
  WaitForTriggerActionSchema,
  WaitUntilActionSchema,
  WindowSchema,
} from "./schemas";

/** Validates one stored value against every schema field the entry edits. */
const ACCEPTS: Record<keyof typeof AUTOMATION_DURATION_FIELDS, (stored: unknown) => boolean> = {
  dwell: (stored) => DurationSchema.safeParse(stored).success,
  delay: (stored) => DelayActionSchema.safeParse({ delay: { seconds: stored } }).success,
  waitTimeout: (stored) =>
    WaitForTriggerActionSchema.safeParse({ wait_for_trigger: { event: "x.y", timeout_seconds: stored } })
      .success &&
    WaitUntilActionSchema.safeParse({ wait_until: { condition: "{{ b }}", timeout_seconds: stored } }).success,
  window: (stored) => WindowSchema.safeParse({ count: 1, minutes: stored }).success,
};

/** The smallest step of a storage: one of its unit (seconds for the object form). */
function stepMs(storedAs: DurationStorage): number {
  return storedAs === "object" ? 1000 : DURATION_UNIT_MS[storedAs];
}

function stored({ ms, storedAs }: { ms: number; storedAs: DurationStorage }): unknown {
  // Below zero the input never writes; model it as the raw negative step.
  if (ms < 0) return storedAs === "object" ? { seconds: -1 } : -1;
  return msToStoredDuration({ ms, storedAs });
}

describe("AUTOMATION_DURATION_FIELDS match the definition schema", () => {
  for (const [key, spec] of Object.entries(AUTOMATION_DURATION_FIELDS)) {
    const accepts = ACCEPTS[key as keyof typeof AUTOMATION_DURATION_FIELDS];
    const minMs = parseDurationLiteral(spec.min) ?? Number.NaN;
    const maxMs = parseDurationLiteral(spec.max) ?? Number.NaN;
    const step = stepMs(spec.storedAs);

    test(`${key}: the bounds are what the schema accepts`, () => {
      expect(accepts(stored({ ms: minMs, storedAs: spec.storedAs }))).toBe(true);
      expect(accepts(stored({ ms: maxMs, storedAs: spec.storedAs }))).toBe(true);
      expect(accepts(stored({ ms: minMs - step, storedAs: spec.storedAs }))).toBe(false);
      expect(accepts(stored({ ms: maxMs + step, storedAs: spec.storedAs }))).toBe(false);
    });

    test(`${key}: every preset is inside the bounds`, () => {
      for (const preset of spec.presets) {
        expect(accepts(stored({ ms: parseDurationLiteral(preset) ?? Number.NaN, storedAs: spec.storedAs }))).toBe(true);
      }
    });
  }
});
