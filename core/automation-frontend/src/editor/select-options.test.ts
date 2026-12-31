import { describe, expect, it } from "bun:test";
import {
  AutomationModeSchema,
  ConcurrencyScopeSchema,
  WindowSchema,
} from "@checkstack/automation-common";
import { CONDITION_KIND_META } from "./condition-kind";
import {
  CONCURRENCY_MODE_LABELS,
  CONCURRENCY_SCOPE_LABELS,
  DELAY_MODE_LABELS,
  HEALTH_STATUS_LABELS,
  NUMERIC_OPERATOR_LABELS,
  REPEAT_MODE_LABELS,
  WINDOW_REFIRE_LABELS,
  optionsOf,
  clampMaxRuns,
  usesMaxRuns,
} from "./select-options";

const ALL = {
  CONCURRENCY_MODE_LABELS,
  CONCURRENCY_SCOPE_LABELS,
  DELAY_MODE_LABELS,
  HEALTH_STATUS_LABELS,
  NUMERIC_OPERATOR_LABELS,
  REPEAT_MODE_LABELS,
  WINDOW_REFIRE_LABELS,
  CONDITION_KIND_META,
};

describe("editor select labels", () => {
  it("are sentence case and never the raw stored value", () => {
    for (const [name, labels] of Object.entries(ALL)) {
      for (const [value, { label }] of Object.entries(labels)) {
        const where = `${name}.${value}`;
        expect({ where, ok: /^[A-Z]/.test(label) }).toEqual({ where, ok: true });
        expect({ where, raw: label.includes("_") }).toEqual({ where, raw: false });
      }
    }
  });

  it("cover every value of the schema enums they label", () => {
    expect(Object.keys(CONCURRENCY_MODE_LABELS).toSorted()).toEqual([...AutomationModeSchema.unwrap().options].toSorted());
    expect(Object.keys(CONCURRENCY_SCOPE_LABELS).toSorted()).toEqual(
      [...ConcurrencyScopeSchema.unwrap().options].toSorted(),
    );
    expect(Object.keys(WINDOW_REFIRE_LABELS).toSorted()).toEqual(
      [...WindowSchema.shape.refire.unwrap().options].toSorted(),
    );
  });

  it("optionsOf keeps the declared order", () => {
    expect(optionsOf(CONCURRENCY_SCOPE_LABELS).map((option) => option.value)).toEqual([
      "automation",
      "context_key",
    ]);
  });

  it("shows max runs only for the modes that use it", () => {
    expect(usesMaxRuns({ mode: "parallel" })).toBe(true);
    expect(usesMaxRuns({ mode: "queued" })).toBe(false);
    expect(usesMaxRuns({ mode: "single" })).toBe(false);
    expect(usesMaxRuns({ mode: "restart" })).toBe(false);
  });

  it("keeps max runs within what can be stored", () => {
    expect(["", "0", "12", "5000"].map((text) => clampMaxRuns({ text }))).toEqual([1, 1, 12, 1000]);
  });
});
