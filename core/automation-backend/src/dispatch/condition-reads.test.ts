import { describe, expect, it } from "bun:test";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import type { Condition } from "@checkstack/automation-common";
import { evaluateCondition } from "./condition";
import {
  CONDITION_READ_KEY,
  readConditionRecord,
  recordConditionReads,
  traceFailedCondition,
  trackScopeReads,
} from "./condition-reads";

const scope: Record<string, unknown> = {
  trigger: { payload: { severity: "high" } },
  variables: {
    ticket: "OPS-1",
    apiToken: "s3cr3t",
    big: "x".repeat(5000),
    other: 1,
    list: [1, 2, 3],
  },
  artifacts: { find: { issue_search: { found: true } } },
  health: {
    system: { status: "degraded" },
    systems: {
      "sys-1": { status: "unhealthy", in_status_for_ms: 600_000 },
      "sys-2": { status: "healthy", in_status_for_ms: 1 },
    },
  },
};

const filters = createDefaultFilterRegistry();

/** Evaluate through the tracker and record, as the engine does. */
function traced(condition: Condition, over: Record<string, unknown> = scope) {
  const tracker = trackScopeReads(over);
  const passed = evaluateCondition(condition, tracker.view, filters, {
    now: evaluatedAt,
  });
  return {
    passed,
    record: recordConditionReads({ paths: tracker.paths(), scope: over, evaluatedAt }),
  };
}

const evaluatedAt = new Date("2026-01-05T10:00:00Z");

describe("trackScopeReads + recordConditionReads", () => {
  it("records exactly the values a nested condition read", () => {
    const { passed, record } = traced({
      and: [
        { state: { entity: "sys-1", status: "unhealthy" } },
        'variables.ticket == "OPS-2" && artifacts.find.issue_search.found',
      ],
    });
    expect(passed).toBe(false);
    expect(record).toEqual({
      evaluatedAt: "2026-01-05T10:00:00.000Z",
      // `artifacts...` sits after a false `&&` part, so it was never read.
      values: {
        health: { systems: { "sys-1": { status: "unhealthy", in_status_for_ms: 600_000 } } },
        variables: { ticket: "OPS-1" },
      },
    });
  });

  it("records a dynamic index read", () => {
    const { record } = traced('variables[trigger.payload.field] == "OPS-1"', {
      ...scope,
      trigger: { payload: { field: "ticket" } },
    });
    expect(record.values).toEqual({ variables: { ticket: "OPS-1" } });
  });

  it("records only the taken side of || and of an any group", () => {
    expect(traced("variables.other || variables.ticket").record.values).toEqual({
      variables: { other: 1 },
    });
    expect(
      traced({ or: ["health.system.status", { state: { entity: "sys-2", status: "healthy" } }] })
        .record.values,
    ).toEqual({ health: { system: { status: "degraded" } } });
  });

  it("records a whole value handed to a filter or read as a unit", () => {
    expect(traced("variables.list | length").record.values).toEqual({
      variables: { list: [1, 2, 3] },
    });
    expect(traced("health.system").record.values).toEqual({
      health: { system: { status: "degraded" } },
    });
  });

  it("redacts a secret-looking variable like example values are redacted", () => {
    const { passed, record } = traced('variables.apiToken == "s3cr3t"');
    expect(passed).toBe(true);
    expect(record.values).toEqual({ variables: { apiToken: "[redacted]" } });
  });

  it("lists a value too large to record and skips unset paths", () => {
    const { record } = traced('variables.big != "" && variables.missing');
    expect(record.values).toEqual({});
    expect(record.omitted).toEqual(["variables.big"]);
  });

  it("does not alias the scope", () => {
    const { record } = traced("health.system.status");
    (record.values.health as { system: { status: string } }).system.status = "x";
    expect((scope.health as { system: { status: string } }).system.status).toBe("degraded");
  });

  it("keeps object identity stable for comparisons", () => {
    expect(traced("health.system == health.system").passed).toBe(
      evaluateCondition("health.system == health.system", scope, filters),
    );
  });
});

describe("traceFailedCondition", () => {
  it("records a failed guard's reads without a mismatch", () => {
    const { record, mismatch } = traceFailedCondition({
      condition: 'variables.ticket == "OPS-2"',
      scope,
      filters,
      evaluatedAt,
    });
    expect(mismatch).toBeUndefined();
    expect(record.traceMismatch).toBeUndefined();
    expect(record.values).toEqual({ variables: { ticket: "OPS-1" } });
  });

  it("flags a traced verdict that differs from the raw one", () => {
    // One object reachable by two paths: the raw scope compares it equal to
    // itself, the tracking view hands out a wrapper per path.
    const shared = { id: 1 };
    const aliased = { variables: { a: shared, b: shared } };
    const condition = "variables.a != variables.b";
    expect(evaluateCondition(condition, aliased, filters)).toBe(false);
    const { record, mismatch } = traceFailedCondition({
      condition,
      scope: aliased,
      filters,
      evaluatedAt,
    });
    expect(mismatch).toContain("held");
    expect(record.traceMismatch).toBe(true);
    expect(record.values).toEqual({ variables: { a: { id: 1 }, b: { id: 1 } } });
  });
});

describe("readConditionRecord", () => {
  it("reads a recorded payload and ignores old rows without one", () => {
    const record = { evaluatedAt: "2026-01-05T10:00:00.000Z", values: {} };
    expect(readConditionRecord({ [CONDITION_READ_KEY]: record })).toEqual(record);
    expect(readConditionRecord(undefined)).toBeUndefined();
    expect(readConditionRecord({ defined: ["a"] })).toBeUndefined();
  });
});
