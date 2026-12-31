import { describe, expect, it } from "bun:test";
import {
  CONDITION_GATE_MESSAGE,
  RUN_RESULT_LABELS,
  failedRunSteps,
  runResult,
  runResultToKind,
  settleWaits,
  runHasStarted,
} from "./run-result";
import { RunResultSchema, type StepStatus } from "./schemas";

const step = (actionPath: string, actionKind: string, status: StepStatus, errorMessage?: string) => ({
  actionPath,
  actionKind,
  status,
  errorMessage,
});

describe("runResult", () => {
  it("never calls a run with a failed step succeeded", () => {
    expect(runResult({ status: "success", failedSteps: 1 })).toBe("finished_with_errors");
    expect(RUN_RESULT_LABELS.finished_with_errors).toBe("Finished with errors");
    expect(runResultToKind({ status: "success", failedSteps: 1 })).toBe("degraded");
  });

  it("keeps every other status as it is stored", () => {
    expect(runResult({ status: "success", failedSteps: 0 })).toBe("success");
    expect(runResult({ status: "failed", failedSteps: 1 })).toBe("failed");
    expect(runResult({ status: "running", failedSteps: 1 })).toBe("running");
  });

  it("has a word and a kind for every result", () => {
    for (const result of RunResultSchema.options) expect(RUN_RESULT_LABELS[result]).toBeTruthy();
    expect(runResultToKind({ status: "failed", failedSteps: 0 })).toBe("down");
    expect(runResultToKind({ status: "waiting", failedSteps: 0 })).toBe("paused");
    expect(runResultToKind({ status: "skipped", failedSteps: 0 })).toBe("neutral");
  });
});

describe("failedRunSteps", () => {
  const paths = (steps: Parameters<typeof failedRunSteps>[0]) =>
    failedRunSteps(steps).map((entry) => entry.actionPath);

  it("counts the step inside a group, not the group", () => {
    expect(
      paths([
        step("actions[0]", "choose", "failed", "boom"),
        step("actions[0].choose[0].then[0]", "action", "failed", "boom"),
        step("actions[1]", "action", "success"),
      ]),
    ).toEqual(["actions[0].choose[0].then[0]"]);
  });

  it("counts a group that failed before any step inside it ran", () => {
    expect(paths([step("actions[0]", "repeat", "failed", "not a list")])).toEqual(["actions[0]"]);
  });

  it("does not count a run that a condition or a stop step ended on purpose", () => {
    expect(
      paths([
        step("actions[0]", "sequence", "failed", CONDITION_GATE_MESSAGE),
        step("actions[0].sequence[0]", "condition", "failed", CONDITION_GATE_MESSAGE),
        step("actions[1]", "choose", "failed", "nothing to do"),
        step("actions[1].choose[0].then[0]", "stop", "success"),
      ]),
    ).toEqual([]);
  });

  it("counts a step that failed in several rounds of a loop once", () => {
    expect(
      paths([
        step("actions[0].repeat[0]", "action", "failed", "a"),
        step("actions[0].repeat[0]", "action", "failed", "b"),
      ]),
    ).toEqual(["actions[0].repeat[0]"]);
  });
});

describe("settleWaits", () => {
  const wait = { actionPath: "actions[0]", status: "waiting" as const };
  const statuses = (args: Parameters<typeof settleWaits>[0]) =>
    settleWaits(args).map((step) => step.status);

  it("does not say a finished run is still waiting", () => {
    expect(statuses({ runStatus: "success", steps: [wait] })).toEqual(["success"]);
  });

  it("counts a wait as done once a later step started", () => {
    const later = { actionPath: "actions[1]", status: "failed" as const };
    expect(statuses({ runStatus: "failed", steps: [wait, later] })).toEqual(["success", "failed"]);
  });

  it("keeps a wait the run did not get past", () => {
    expect(statuses({ runStatus: "waiting", steps: [wait] })).toEqual(["waiting"]);
    expect(statuses({ runStatus: "cancelled", steps: [wait] })).toEqual(["waiting"]);
  });
});

describe("runHasStarted", () => {
  const at = new Date("2026-01-01T00:00:00Z");
  const later = new Date("2026-01-01T00:05:00Z");

  it("is false while a run waits for the run before it", () => {
    expect(runHasStarted({ status: "pending", startedAt: at, queuedAt: at })).toBe(false);
  });

  it("is false for a run canceled while it waited", () => {
    expect(runHasStarted({ status: "cancelled", startedAt: at, queuedAt: at })).toBe(false);
  });

  it("is true once a waiting run was started, and for every run that never waited", () => {
    expect(runHasStarted({ status: "cancelled", startedAt: later, queuedAt: at })).toBe(true);
    expect(runHasStarted({ status: "cancelled", startedAt: at })).toBe(true);
    expect(runHasStarted({ status: "success", startedAt: at })).toBe(true);
  });
});
