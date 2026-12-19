import { describe, expect, it } from "bun:test";
import { resolveExampleScope } from "./example-scope-source";

const RUN = {
  id: "run-1",
  triggerEventId: "incident.incident.created",
  triggerPayload: { title: "API down", apiToken: "abc123" },
  startedAt: new Date("2026-12-01T10:00:00Z"),
  status: "failed",
};

const ARTIFACTS = [
  {
    artifactType: "integration-jira.issue",
    actionId: "open_jira",
    data: { issueKey: "OPS-1", password: "hunter2" },
  },
];

const SAMPLE = {
  event: "incident.incident.created",
  payload: { title: "Example incident" },
};

describe("resolveExampleScope", () => {
  it("uses the latest run when no run is requested", () => {
    const result = resolveExampleScope({
      requestedRunId: undefined,
      run: RUN,
      artifactRows: ARTIFACTS,
      sample: SAMPLE,
    });
    expect(result.source).toBe("last-run");
    expect(result.runId).toBe("run-1");
    expect(result.runStatus).toBe("failed");
    expect(result.runAt).toEqual(RUN.startedAt);
    expect(result.missingRunId).toBeUndefined();
  });

  it("uses the requested run and marks it as a picked run", () => {
    const result = resolveExampleScope({
      requestedRunId: "run-1",
      run: RUN,
      artifactRows: ARTIFACTS,
      sample: SAMPLE,
    });
    expect(result.source).toBe("run");
    expect(result.runId).toBe("run-1");
    expect(result.trigger.event).toBe("incident.incident.created");
  });

  it("redacts sensitive keys exactly like the latest-run example", () => {
    const picked = resolveExampleScope({
      requestedRunId: "run-1",
      run: RUN,
      artifactRows: ARTIFACTS,
      sample: SAMPLE,
    });
    const latest = resolveExampleScope({
      requestedRunId: undefined,
      run: RUN,
      artifactRows: ARTIFACTS,
      sample: SAMPLE,
    });
    expect(picked.trigger.payload).toEqual({
      title: "API down",
      apiToken: "[redacted]",
    });
    expect(picked.artifacts.open_jira).toEqual({
      issueKey: "OPS-1",
      password: "[redacted]",
    });
    expect(picked.trigger).toEqual(latest.trigger);
    expect(picked.artifacts).toEqual(latest.artifacts);
  });

  it("falls back to the schema example and names the missing run", () => {
    // A run of another automation is fetched as "no run" (the query filters
    // by the authorized automation id), so it lands here too.
    const result = resolveExampleScope({
      requestedRunId: "gone",
      run: undefined,
      artifactRows: [],
      sample: SAMPLE,
    });
    expect(result.source).toBe("sample");
    expect(result.missingRunId).toBe("gone");
    expect(result.trigger.payload).toEqual({ title: "Example incident" });
    expect(result.runId).toBeUndefined();
  });

  it("uses the schema example without a notice when the automation never ran", () => {
    const result = resolveExampleScope({
      requestedRunId: undefined,
      run: undefined,
      artifactRows: [],
      sample: SAMPLE,
    });
    expect(result.source).toBe("sample");
    expect(result.missingRunId).toBeUndefined();
  });

  it("returns none when there is no trigger schema to build from", () => {
    const result = resolveExampleScope({
      requestedRunId: "gone",
      run: undefined,
      artifactRows: [],
      sample: { event: "unknown.event", payload: undefined },
    });
    expect(result.source).toBe("none");
    expect(result.trigger.event).toBe("unknown.event");
    expect(result.missingRunId).toBe("gone");
  });
});
