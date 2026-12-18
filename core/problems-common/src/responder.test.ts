import { describe, expect, it } from "bun:test";
import { canAssignResponder, nextResponder } from "./responder";
import {
  fixtureAnomalyKind,
  fixtureFacts,
  fixtureHealthKind,
  LEAK_MATRIX_SYSTEM,
  leakMatrixCallers,
} from "./test-fixtures";

const kinds = [fixtureHealthKind, fixtureAnomalyKind];

describe("canAssignResponder (per principal kind)", () => {
  const expected: Record<string, { health: boolean; anomaly: boolean }> = {
    "system reader without the anomaly rule": { health: true, anomaly: false },
    "system reader with the anomaly rule": { health: true, anomaly: true },
    "team-only member granted S, with the anomaly rule": {
      health: true,
      anomaly: true,
    },
    neither: { health: false, anomaly: false },
    "service principal": { health: true, anomaly: true },
  };
  for (const { caller } of leakMatrixCallers) {
    it(`a ${caller.name}`, () => {
      const facts = fixtureFacts({ caller });
      const want = expected[caller.name]!;
      expect(
        canAssignResponder({
          kinds,
          facts,
          row: { kindId: fixtureHealthKind.kindId, gateId: LEAK_MATRIX_SYSTEM },
        }),
      ).toBe(want.health);
      expect(
        canAssignResponder({
          kinds,
          facts,
          row: {
            kindId: fixtureAnomalyKind.kindId,
            gateId: LEAK_MATRIX_SYSTEM,
          },
        }),
      ).toBe(want.anomaly);
    });
  }

  it("a team grant on S does not reach another system", () => {
    const facts = fixtureFacts({ caller: leakMatrixCallers[2]!.caller });
    expect(
      canAssignResponder({
        kinds,
        facts,
        row: { kindId: fixtureHealthKind.kindId, gateId: "other" },
      }),
    ).toBe(false);
  });
});

describe("nextResponder", () => {
  it("sets, clears and ignores no-ops", () => {
    expect(
      nextResponder({ current: null, requested: "u1", onlyIfUnset: false }),
    ).toEqual({ change: "set", responderUserId: "u1" });
    expect(
      nextResponder({ current: "u1", requested: "u2", onlyIfUnset: false }),
    ).toEqual({ change: "set", responderUserId: "u2" });
    expect(
      nextResponder({ current: "u1", requested: null, onlyIfUnset: false }),
    ).toEqual({ change: "cleared", responderUserId: null });
    expect(
      nextResponder({ current: "u1", requested: "u1", onlyIfUnset: false }),
    ).toEqual({ change: "unchanged", responderUserId: "u1" });
  });
  it("onlyIfUnset never overwrites", () => {
    expect(
      nextResponder({ current: "u1", requested: "u2", onlyIfUnset: true }),
    ).toEqual({ change: "unchanged", responderUserId: "u1" });
    expect(
      nextResponder({ current: null, requested: "u2", onlyIfUnset: true }),
    ).toEqual({ change: "set", responderUserId: "u2" });
  });
});
