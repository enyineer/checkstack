import { describe, expect, it } from "bun:test";
import {
  applyObservation,
  HEALTHY_STATE,
  type HealthObservation,
  type ProviderHealthState,
} from "./provider-health";

const T0 = Date.UTC(2026, 0, 1);
const at = (minutes: number) => new Date(T0 + minutes * 60_000);

const unknown = (
  minute: number,
  { destination, alertId, callId }: { destination: string; alertId?: string; callId?: string },
): HealthObservation => ({
  at: at(minute),
  source: "call",
  ok: false,
  failure: { cause: "unknown", message: "403 Forbidden" },
  destination,
  alertId,
  callId,
});

const down = (
  minute: number,
  stage: "setup" | "reach" | "sign-in" | "call",
  source: "call" | "check" = "call",
): HealthObservation => ({
  at: at(minute),
  source,
  ok: false,
  failure: { cause: "provider", stage, message: "broken" },
});

function run(observations: HealthObservation[]) {
  let state: ProviderHealthState = HEALTHY_STATE;
  const reports = observations.map((observation) => {
    const step = applyObservation({ state, observation });
    state = step.state;
    return step.report;
  });
  return { state, reports };
}

describe("provider health", () => {
  it("opens at once for a failure on the provider's side", () => {
    const { state, reports } = run([down(0, "reach")]);
    expect(reports).toEqual(["bad"]);
    expect(state.stage).toBe("reach");
  });

  it("never opens because of the person called", () => {
    const callee: HealthObservation = {
      at: at(0),
      source: "call",
      ok: false,
      failure: { cause: "callee", message: "486 Busy Here" },
    };
    const { state, reports } = run([callee, callee, callee]);
    expect(reports).not.toContain("bad");
    expect(state.stage).toBeNull();
  });

  it("needs two destinations or three alerts before an unexplained failure counts", () => {
    // One blocked number, redialed for one alert.
    expect(
      run([
        unknown(0, { destination: "+15550001", alertId: "n1" }),
        unknown(1, { destination: "+15550001", alertId: "n1" }),
        unknown(2, { destination: "+15550001", alertId: "n1" }),
      ]).state.stage,
    ).toBeNull();
    expect(
      run([
        unknown(0, { destination: "+15550001", alertId: "n1" }),
        unknown(1, { destination: "+15550002", alertId: "n1" }),
      ]).state.stage,
    ).toBe("call");
    expect(
      run(
        ["n1", "n2", "n3"].map((alertId, index) =>
          unknown(index, { destination: "+15550001", alertId }),
        ),
      ).state.stage,
    ).toBe("call");
    // Redials of a test call are one attempt.
    expect(
      run(
        ["c1", "c1-r1", "c1-r2"].map((callId, index) =>
          unknown(index, { destination: "+15550001", callId }),
        ),
      ).state.stage,
    ).toBeNull();
  });

  it("forgets unexplained failures after a call that worked, and never stores the number", () => {
    const { state } = run([
      unknown(0, { destination: "+15550001", alertId: "n1" }),
      { at: at(1), source: "call", ok: true, checked: "call" },
      unknown(2, { destination: "+15550002", alertId: "n2" }),
    ]);
    expect(state.stage).toBeNull();
    expect(state.unknownDestinations).toHaveLength(1);
    expect(state.unknownDestinations[0]).not.toContain("5550002");
  });

  it("closes only when a success got at least as far as the failure", () => {
    const shallow: HealthObservation = { at: at(1), source: "check", ok: true, checked: "reach" };
    expect(run([down(0, "sign-in"), shallow]).state.stage).toBe("sign-in");
    expect(run([down(0, "reach"), shallow]).state.stage).toBeNull();
    expect(
      run([down(0, "call"), { at: at(1), source: "call", ok: true, checked: "call" }]).reports,
    ).toEqual(["bad", "clear"]);
  });

  it("waits 5, 15 and then 60 minutes after rejected sign-ins of checks", () => {
    let state: ProviderHealthState = HEALTHY_STATE;
    const waits: number[] = [];
    for (const minute of [0, 100, 200, 300]) {
      state = applyObservation({ state, observation: down(minute, "sign-in", "check") }).state;
      waits.push((state.nextProbeAt!.getTime() - at(minute).getTime()) / 60_000);
    }
    expect(waits).toEqual([5, 15, 60, 60]);
  });

  it("ignores what was observed before the settings were saved", () => {
    const state = { ...HEALTHY_STATE, resetAt: at(10) };
    expect(applyObservation({ state, observation: down(5, "reach") }).report).toBe("none");
  });

  it("does not let a check that started earlier close a failure seen since", () => {
    const older: HealthObservation = { at: at(1), source: "check", ok: true, checked: "call" };
    expect(run([down(2, "reach"), older]).state.stage).toBe("reach");
  });

  it("counts the alert calls that failed", () => {
    const failed = (minute: number, alertId: string): HealthObservation => ({
      ...down(minute, "reach"),
      ...{ ok: false, failure: { cause: "provider", stage: "reach", message: "x" }, alertId },
    });
    expect(run([failed(0, "n1"), failed(1, "n1"), failed(2, "n2")]).state.failedAlerts).toHaveLength(2);
  });
});
