import { describe, expect, it } from "bun:test";
import type { CallFlowSummary } from "@checkstack/voice-common";
import { flowDefaultLabel, flowScopeLabel } from "./flow-scope.logic";

const flow = (scope: CallFlowSummary["scope"]): CallFlowSummary => ({
  id: "f1",
  name: "Critical incident call",
  scope,
  isDefault: true,
  language: "en",
  nodeCount: 3,
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const names = new Map([["t1", "Payments"]]);

describe("flow scope labels", () => {
  it("names the team a flow belongs to", () => {
    const f = flow({ kind: "team", teamId: "t1" });
    expect(flowScopeLabel({ flow: f, teamNames: names })).toBe("Payments");
    expect(flowDefaultLabel({ flow: f, teamNames: names })).toBe("Default for Payments");
  });
  it("falls back to a generic name for a team the caller cannot see", () => {
    const f = flow({ kind: "team", teamId: "nope" });
    expect(flowScopeLabel({ flow: f, teamNames: names })).toBe("A team");
    expect(flowDefaultLabel({ flow: f, teamNames: names })).toBe("Default for a team");
  });
  it("calls a global flow everyone's", () => {
    const f = flow({ kind: "global" });
    expect(flowScopeLabel({ flow: f, teamNames: names })).toBe("Everyone");
    expect(flowDefaultLabel({ flow: f, teamNames: names })).toBe("Default for everyone");
  });
});
