import { describe, expect, it } from "bun:test";
import { numericStateTrigger } from "./automations";

type Payload = Parameters<
  NonNullable<typeof numericStateTrigger.contextKey>
>[0]["payload"];

const payloadOf = (extra: Record<string, unknown>) =>
  ({
    systemId: "sys-1",
    configurationId: "c",
    status: "healthy",
    ...extra,
  }) as unknown as Payload;

describe("healthcheck numeric_state trigger", () => {
  it("is hook-backed on healthcheck.check.completed and keeps its pre-1.0 id as an alias", () => {
    expect(numericStateTrigger.hook?.id).toBe("healthcheck.check.completed");
    expect(numericStateTrigger.setup).toBeUndefined();
    expect(numericStateTrigger.aliases).toEqual(["automation.numeric_state"]);
  });

  it("extracts systemId as the context key", async () => {
    expect(
      await numericStateTrigger.contextKey?.({
        payload: payloadOf({ field: "latencyMs", value: 1 }),
      }),
    ).toBe("sys-1");
  });

  it("fires when top-level latencyMs is above the bound", async () => {
    const payload = payloadOf({ status: "degraded", latencyMs: 600 });
    expect(
      await numericStateTrigger.evaluateConfig!({
        payload,
        config: { field: "latencyMs", above: 500 },
      }),
    ).toBe(true);
    expect(
      await numericStateTrigger.evaluateConfig!({
        payload,
        config: { field: "latencyMs", above: 700 },
      }),
    ).toBe(false);
  });

  it("reads a collector field under result (collectors map)", async () => {
    const payload = payloadOf({ result: { http: { responseTimeMs: 120 } } });
    expect(
      await numericStateTrigger.evaluateConfig!({
        payload,
        config: { field: "collectors.http.responseTimeMs", below: 200 },
      }),
    ).toBe(true);
    expect(
      await numericStateTrigger.evaluateConfig!({
        payload,
        config: { field: "collectors.http.responseTimeMs", below: 100 },
      }),
    ).toBe(false);
  });

  it("does not fire when the field is missing", async () => {
    expect(
      await numericStateTrigger.evaluateConfig!({
        payload: payloadOf({}),
        config: { field: "latencyMs", above: 1 },
      }),
    ).toBe(false);
  });

  it("projects the watched field and the crossing value into the run payload", async () => {
    const projected = await numericStateTrigger.projectPayload!({
      payload: payloadOf({ latencyMs: 600 }),
      config: { field: "latencyMs", above: 500 },
    });
    expect(projected).toMatchObject({ field: "latencyMs", value: 600 });
  });
});
