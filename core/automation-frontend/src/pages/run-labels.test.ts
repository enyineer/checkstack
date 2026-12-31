import { describe, expect, it } from "bun:test";
import { describeRunSubject, describeStepPath, stepNote } from "./run-labels";

describe("describeRunSubject", () => {
  it("names a Jira issue and its phase", () => {
    expect(describeRunSubject({ payload: { issueKey: "OPS-1", lifecycle: "closed", event: "deleted" } })).toBe(
      "OPS-1 · closed",
    );
  });
  it("names an incident or a system", () => {
    expect(describeRunSubject({ payload: { title: "DB down" } })).toBe("DB down");
    expect(describeRunSubject({ payload: { systemName: "Payments", newStatus: "degraded" } })).toBe(
      "Payments · Degraded",
    );
    // The pages say "Down", so the event value never reaches the reader.
    expect(describeRunSubject({ payload: { systemName: "Payments", newStatus: "unhealthy" } })).toBe(
      "Payments · Down",
    );
  });
  it("says nothing when the event names nothing, never an id", () => {
    expect(describeRunSubject({ payload: { systemId: "sys-1" } })).toBeUndefined();
    expect(describeRunSubject({ payload: {} })).toBeUndefined();
  });
});

describe("describeStepPath", () => {
  it.each([
    ["actions[0]", "Step 1"],
    ["actions[0].choose[2].sequence[0]", "Step 1 › branch 3 › step 1"],
    ["actions[1].else[0]", "Step 2 › else › step 1"],
    ["actions[0].parallel[1]", "Step 1 › lane 2"],
  ])("%s -> %s", (path, label) => {
    expect(describeStepPath(path)).toBe(label);
  });
  it("keeps unknown shapes raw", () => {
    expect(describeStepPath("weird.path")).toBe("weird.path");
  });
});

describe("stepNote", () => {
  it("is red only for a step that failed", () => {
    expect(stepNote({ step: { status: "failed", errorMessage: "HTTP 401" } })).toEqual({
      text: "Failed",
      tone: "danger",
    });
    expect(stepNote({ step: { status: "skipped", errorMessage: "disabled" } })).toEqual({
      text: "Skipped: this step is switched off",
      tone: "neutral",
    });
    expect(
      stepNote({ step: { status: "failed", errorMessage: "condition gate failed" } })?.tone,
    ).toBe("neutral");
    expect(stepNote({ step: { status: "success" } })).toBeUndefined();
    expect(stepNote({ step: { status: "waiting" }, runOver: true })?.text).toBe(
      "It was still waiting when the run ended",
    );
  });
});
