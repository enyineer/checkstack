import { describe, expect, it } from "bun:test";
import {
  fixtureAnomalyKind,
  fixtureAnomalyRule,
  fixtureHealthKind,
  fixtureSatelliteKind,
  fixtureSatelliteRule,
  fixtureSystemRead,
  fixtureSystemType,
} from "@checkstack/problems-common/testing";
import { findGateProblems } from "./gate-guard";
import { resolveGateFacts } from "./facts";
import { dispatchJobId, timerJobId } from "./jobs";

const gates = [fixtureHealthKind, fixtureAnomalyKind, fixtureSatelliteKind].map((kind) => ({
  id: kind.id,
  gate: kind.gate,
}));

describe("findGateProblems (boot guard)", () => {
  it("passes when every gate rule and type is registered", () => {
    const rules = new Set(
      [fixtureSystemRead, fixtureAnomalyRule, fixtureSatelliteRule].map((rule) => rule.qualifiedId),
    );
    expect(
      findGateProblems({
        gates,
        registeredRuleIds: rules,
        registeredResourceTypes: new Set([fixtureSystemType]),
      }),
    ).toEqual([]);
  });

  it("names every unregistered rule and resource type", () => {
    const issues = findGateProblems({
      gates,
      registeredRuleIds: new Set(),
      registeredResourceTypes: new Set(),
    });
    expect(issues.some((i) => i.includes(fixtureAnomalyRule.qualifiedId))).toBe(true);
    expect(issues.some((i) => i.includes(`resource type ${fixtureSystemType}`))).toBe(true);
  });
});

describe("resolveGateFacts", () => {
  it("resolves each resource type once", async () => {
    const calls: string[] = [];
    const facts = await resolveGateFacts({
      auth: {
        resolveReadScope: async ({ objectType }) => {
          calls.push(objectType);
          return { kind: "ids", ids: ["s1"] };
        },
      },
      user: { type: "user", id: "u", accessRules: [fixtureSystemRead.qualifiedId] },
      gates: gates.map((g) => g.gate),
    });
    expect(calls).toEqual([fixtureSystemType]);
    expect(facts.scopeOf(fixtureSystemType)).toEqual({ kind: "ids", ids: ["s1"] });
    expect(facts.hasRule(fixtureSystemRead)).toBe(true);
    expect(facts.hasRule(fixtureAnomalyRule)).toBe(false);
  });

  it("fails when auth cannot be asked: no problems would read as all clear", async () => {
    await expect(
      resolveGateFacts({
        auth: {
          resolveReadScope: async () => {
            throw new Error("auth down");
          },
        },
        user: { type: "user", id: "u", accessRules: [fixtureSystemRead.qualifiedId] },
        gates: gates.map((g) => g.gate),
      }),
    ).rejects.toThrow("auth down");
  });

  it("gives service principals every rule and an unrestricted scope", async () => {
    const facts = await resolveGateFacts({
      auth: { resolveReadScope: async () => ({ kind: "ids", ids: [] }) },
      user: { type: "service", pluginId: "x" },
      gates: [],
    });
    expect(facts.isService).toBe(true);
    expect(facts.scopeOf(fixtureSystemType)).toEqual({ kind: "all", except: [] });
  });
});

describe("job ids", () => {
  it("are deterministic per (problem, closeAt) and (problem, seq)", () => {
    const closeAt = new Date("2026-01-01T00:00:00Z");
    expect(timerJobId({ problemId: "p", closeAt })).toBe(`timer:p:${closeAt.getTime()}`);
    expect(dispatchJobId({ problemId: "p", seq: 3 })).toBe("dispatch:p:3");
  });
});
