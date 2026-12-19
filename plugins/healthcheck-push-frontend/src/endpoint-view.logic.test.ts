import { describe, expect, it } from "bun:test";
import {
  describeEndpointState,
  describeLastPing,
  describeNextDeadline,
  sliceLabel,
} from "./endpoint-view.logic";

const NOW = new Date("2025-01-01T12:00:00Z");

describe("describeEndpointState", () => {
  it("names every state in words and colours failures", () => {
    expect(describeEndpointState({ state: "ok" })).toEqual({ label: "Last call succeeded", status: "up" });
    expect(describeEndpointState({ state: "failed" }).status).toBe("down");
    expect(describeEndpointState({ state: "late" }).status).toBe("down");
    expect(describeEndpointState({ state: "waiting" }).status).toBe("nodata");
    expect(describeEndpointState({ state: "no-endpoint" }).label).toBe("No URL yet");
    expect(describeEndpointState({ state: "running" }).label).toBe("Job is running");
  });
});

describe("describeLastPing", () => {
  it("says when there was no call, and how long ago otherwise", () => {
    expect(describeLastPing({ endpoint: { lastPingAt: null } })).toBe("No call received yet");
    expect(
      describeLastPing({ endpoint: { lastPingAt: new Date(Date.now() - 3 * 60_000).toISOString() } }),
    ).toContain("ago");
  });
});

describe("describeNextDeadline", () => {
  it("is empty without a deadline, due for the future and overdue for the past", () => {
    expect(describeNextDeadline({ endpoint: { nextDeadline: null, state: "waiting" }, now: NOW })).toBeUndefined();
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const past = new Date(Date.now() - 3_600_000).toISOString();
    expect(describeNextDeadline({ endpoint: { nextDeadline: future, state: "ok" }, now: new Date() })).toContain(
      "Next call due in",
    );
    expect(describeNextDeadline({ endpoint: { nextDeadline: past, state: "late" }, now: new Date() })).toContain(
      "Was due",
    );
  });
});

describe("sliceLabel", () => {
  it("uses the environment name, or the system", () => {
    expect(sliceLabel({ endpoint: { environmentName: "Production" } })).toBe("Production");
    expect(sliceLabel({ endpoint: { environmentName: null } })).toBe("This system");
  });
});
