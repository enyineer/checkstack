import { describe, it, expect } from "bun:test";
import type { TelemetrySource } from "@checkstack/telemetry-common";
import { derivePushLiveness, deriveSourceHealth, deriveSourceStatus } from "./source-health.logic";

const runAt = new Date("2026-07-14T10:00:00Z");
const updatedAt = new Date("2026-07-14T09:00:00Z");

const source = (over: Partial<TelemetrySource>): TelemetrySource => ({
  id: "s1",
  sourceTypeId: "demo.poller",
  name: "prod",
  description: null,
  config: {},
  storedSecretFields: [],
  bindings: [{ signal: "metrics", streamId: "stream-1" }],
  bindingStreamNames: {},
  enabled: true,
  intervalSeconds: null,
  satelliteId: null,
  lastRunAt: null,
  lastError: null,
  consecutiveFailures: 0,
  createdAt: updatedAt,
  updatedAt,
  ...over,
});

describe("deriveSourceHealth", () => {
  it("is healthy with no consecutive failures", () => {
    const health = deriveSourceHealth(source({ lastRunAt: runAt }));
    expect(health.failing).toBe(false);
    expect(health.timeLabel).toBe("ran");
    expect(health.timeAt).toBe(runAt);
  });

  it("is failing and surfaces the error and count", () => {
    const health = deriveSourceHealth(
      source({ consecutiveFailures: 3, lastError: "connect ECONNREFUSED", lastRunAt: runAt }),
    );
    expect(health.failing).toBe(true);
    expect(health.consecutiveFailures).toBe(3);
    expect(health.lastError).toBe("connect ECONNREFUSED");
  });

  it("falls back to updatedAt when the source has never run", () => {
    const health = deriveSourceHealth(source({ lastRunAt: null }));
    expect(health.timeLabel).toBe("updated");
    expect(health.timeAt).toBe(updatedAt);
  });
});

describe("derivePushLiveness", () => {
  it("reports the last received time once ingest has stamped lastRunAt", () => {
    const liveness = derivePushLiveness(source({ lastRunAt: runAt }));
    expect(liveness.received).toBe(true);
    expect(liveness.receivedAt).toBe(runAt);
  });

  it("reports never-received when lastRunAt is null", () => {
    const liveness = derivePushLiveness(source({ lastRunAt: null }));
    expect(liveness.received).toBe(false);
    expect(liveness.receivedAt).toBeNull();
  });
});

describe("deriveSourceStatus", () => {
  it("shows an error noted without a failed run", () => {
    expect(
      deriveSourceStatus(source({ lastError: "Deliveries are refused" })),
    ).toEqual({
      status: "down",
      label: "Not working",
      failures: 0,
      error: "Deliveries are refused",
    });
  });

  it("says Working only for a source that is on and brought data", () => {
    expect(deriveSourceStatus(source({ lastRunAt: runAt }))).toMatchObject({
      status: "up",
      label: "Working",
    });
    expect(deriveSourceStatus(source({ lastRunAt: null }))).toMatchObject({
      status: "neutral",
      label: "No data yet",
    });
    expect(deriveSourceStatus(source({ lastRunAt: runAt, enabled: false }))).toMatchObject({
      status: "neutral",
      label: "Off",
    });
  });

  it("keeps the whole error of a source that does not work", () => {
    const lastError = "connect ECONNREFUSED ".repeat(20);
    expect(deriveSourceStatus(source({ consecutiveFailures: 3, lastError }))).toEqual({
      status: "down",
      label: "Not working",
      failures: 3,
      error: lastError,
    });
  });
});
