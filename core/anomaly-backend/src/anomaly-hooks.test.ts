import { describe, expect, it } from "bun:test";
import { anomalyHooks } from "@checkstack/anomaly-common";
import { anomalyHookOf, announceAnomalyChange } from "./anomaly-hooks";

const base = {
  systemId: "s1",
  environmentId: null,
  configurationId: "c1",
  signal: "collectors.http.latencyMs",
  kind: "spike" as const,
  active: true,
  suppressed: false,
  severity: "suspicious" as const,
  startedAt: "2026-01-01T00:00:00.000Z",
  confirmedAt: null,
};
const state = (s: "suspicious" | "anomaly" | "recovered") => ({
  ...base,
  state: s,
  confirmedAt: s === "suspicious" ? null : "2026-01-01T00:05:00.000Z",
});
const at = "2026-01-01T00:06:00.000Z";

describe("anomalyHookOf", () => {
  it("detects a suspicion that confirmed", () => {
    const hook = anomalyHookOf({ change: { id: "a1", prev: state("suspicious"), next: state("anomaly"), occurredAt: at } });
    expect(hook?.event).toBe("detected");
    expect(anomalyHooks.detected.payload.safeParse(hook?.payload).success).toBe(true);
    expect(hook?.payload).toMatchObject({ anomalyId: "a1", systemId: "s1", signal: "collectors.http.latencyMs", occurredAt: at });
  });
  it("detects a brand new confirmed anomaly and a recovered one coming back", () => {
    expect(anomalyHookOf({ change: { id: "a", prev: null, next: state("anomaly"), occurredAt: at } })?.event).toBe("detected");
    expect(anomalyHookOf({ change: { id: "a", prev: state("recovered"), next: state("anomaly"), occurredAt: at } })?.event).toBe("detected");
  });
  it("clears a confirmed anomaly that recovered or was removed", () => {
    expect(anomalyHookOf({ change: { id: "a", prev: state("anomaly"), next: state("recovered"), occurredAt: at } })?.event).toBe("cleared");
    expect(anomalyHookOf({ change: { id: "a", prev: state("anomaly"), next: null, occurredAt: at } })?.event).toBe("cleared");
  });
  it("announces nothing for a suspicion, a no-op or an unconfirmed removal", () => {
    expect(anomalyHookOf({ change: { id: "a", prev: null, next: state("suspicious"), occurredAt: at } })).toBeUndefined();
    expect(anomalyHookOf({ change: { id: "a", prev: state("suspicious"), next: null, occurredAt: at } })).toBeUndefined();
    expect(anomalyHookOf({ change: { id: "a", prev: state("anomaly"), next: { ...state("anomaly"), suppressed: true }, occurredAt: at } })).toBeUndefined();
  });
  it("emits through the given emitter", async () => {
    const calls: string[] = [];
    const calledWith: unknown[] = [];
    const tx = { marker: "the-write-tx" };
    await announceAnomalyChange({
      emitHook: async ({ hook, tx: given }) => { calls.push(hook.id); calledWith.push(given); },
      tx: tx as never,
      change: { id: "a", prev: state("anomaly"), next: state("recovered"), occurredAt: at },
    });
    expect(calls).toEqual(["anomaly.anomaly.cleared"]);
    expect(calledWith).toEqual([tx]);
  });
});
