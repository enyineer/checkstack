import { describe, expect, it } from "bun:test";
import { describeRunSubject, describeStepKind, describeStepPath } from "./run-labels";

describe("describeRunSubject", () => {
  it("names a Jira issue and its phase", () => {
    expect(describeRunSubject({ payload: { issueKey: "OPS-1", lifecycle: "closed", event: "deleted" }, contextKey: "c:OPS-1" })).toBe(
      "OPS-1 · closed",
    );
  });
  it("names an incident or a system", () => {
    expect(describeRunSubject({ payload: { title: "DB down" }, contextKey: "inc-1" })).toBe("DB down");
    expect(describeRunSubject({ payload: { systemName: "Payments", newStatus: "degraded" }, contextKey: null })).toBe(
      "Payments · degraded",
    );
  });
  it("falls back to the context key, then nothing", () => {
    expect(describeRunSubject({ payload: {}, contextKey: "sys-1" })).toBe("sys-1");
    expect(describeRunSubject({ payload: {}, contextKey: null })).toBeUndefined();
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

describe("describeStepKind", () => {
  it("names a step like the editor does, never by its stored kind", () => {
    expect(describeStepKind({ kind: "wait_for_trigger" })).toBe("Wait for trigger");
    expect(describeStepKind({ kind: "set_subject" })).toBe("Set this run's system");
    expect(describeStepKind({ kind: "future_kind" })).toBe("future_kind");
  });
});
