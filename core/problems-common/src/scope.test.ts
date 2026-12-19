import { describe, expect, it } from "bun:test";
import {
  buildProblemScopeClauses,
  canReadRef,
  scopeClausesAllow,
} from "./scope";
import {
  fixtureAnomalyKind,
  fixtureFacts,
  fixtureHealthKind,
  fixtureSatelliteKind,
  fixtureSatelliteRule,
  LEAK_MATRIX_SYSTEM,
  leakMatrixCallers,
} from "./test-fixtures";

const kinds = [fixtureHealthKind, fixtureAnomalyKind];

// One health problem and one anomaly problem on system S (problems-v3 s3).
const rows = [
  { kindId: fixtureHealthKind.kindId, gateId: LEAK_MATRIX_SYSTEM },
  { kindId: fixtureAnomalyKind.kindId, gateId: LEAK_MATRIX_SYSTEM },
];

describe("per-kind read predicate (exact leak test)", () => {
  for (const { caller, expected } of leakMatrixCallers) {
    it(`a ${caller.name} sees ${expected.length} problem(s)`, () => {
      const clauses = buildProblemScopeClauses({ kinds, facts: fixtureFacts({ caller }) });
      const visible = rows
        .filter((row) => scopeClausesAllow({ clauses, row }))
        .map((row) => row.kindId);
      expect(visible.toSorted()).toEqual(expected.toSorted());
    });
  }

  it("leaves kinds the caller cannot read out of the predicate entirely", () => {
    const clauses = buildProblemScopeClauses({
      kinds,
      facts: fixtureFacts({ caller: leakMatrixCallers[0]!.caller }),
    });
    expect(clauses.flatMap((c) => c.kindIds)).toEqual([fixtureHealthKind.kindId]);
  });

  it("does not admit another system through a team grant on S", () => {
    const clauses = buildProblemScopeClauses({
      kinds,
      facts: fixtureFacts({ caller: leakMatrixCallers[2]!.caller }),
    });
    expect(
      scopeClausesAllow({ clauses, row: { kindId: fixtureHealthKind.kindId, gateId: "other" } }),
    ).toBe(false);
  });

  it("admin-only kinds need the global rule, whatever the system grants", () => {
    const facts = fixtureFacts({ caller: leakMatrixCallers[1]!.caller });
    expect(canReadRef({ gate: fixtureSatelliteKind.gate, gateId: "sat-1", facts })).toBe(false);
    expect(
      canReadRef({
        gate: fixtureSatelliteKind.gate,
        gateId: "sat-1",
        facts: fixtureFacts({ caller: { name: "admin", rules: [fixtureSatelliteRule] } }),
      }),
    ).toBe(true);
  });
});
