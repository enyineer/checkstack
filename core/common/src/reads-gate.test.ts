import { describe, expect, it } from "bun:test";
import { defineResource } from "./access-utils";
import type { InstanceAccess } from "./access-utils";
import type { ProcedureMetadataBase } from "./types";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  evaluateGate,
  type GatePrincipal,
  NO_TEAM_GRANTS,
} from "./gate";
import { readsGate } from "./reads-gate";

const widget = defineResource({
  plugin: { pluginId: "demo" },
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: { read: { description: "read" }, manage: { description: "manage" } },
}).rules;

function procedure({
  userType = "authenticated",
  access = [],
  instanceAccess,
}: {
  userType?: ProcedureMetadataBase["userType"];
  access?: ProcedureMetadataBase["access"];
  instanceAccess?: InstanceAccess;
}): ProcedureWithMeta {
  return { "~orpc": { meta: { userType, operationType: "query", access, instanceAccess } } };
}

function principal(overrides: Partial<GatePrincipal> = {}): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
    ...overrides,
  };
}

const guest = principal({ isAuthenticated: false });
const passes = (gate: ReturnType<typeof readsGate>, who: GatePrincipal) =>
  gate === undefined || evaluateGate({ gate, principal: who });

describe("readsGate", () => {
  it("does not gate a section that declares no reads", () => {
    expect(readsGate({ reads: [] })).toBeUndefined();
  });

  it("keeps a guest out of a signed-in-only ruleless read", () => {
    const gate = readsGate({ reads: [procedure({ userType: "authenticated" })] });
    expect(passes(gate, guest)).toBe(false);
    expect(passes(gate, principal())).toBe(true);
  });

  it("lets everyone into a public ruleless read", () => {
    const gate = readsGate({ reads: [procedure({ userType: "public" })] });
    expect(passes(gate, guest)).toBe(true);
  });

  it("needs the global rule for a global-only read", () => {
    const gate = readsGate({
      reads: [procedure({ access: [widget.read], instanceAccess: { by: "global" } })],
    });
    expect(passes(gate, principal())).toBe(false);
    expect(passes(gate, principal({ isInAnyTeam: true }))).toBe(false);
    expect(passes(gate, principal({ accessRules: ["demo.widget.read"] }))).toBe(true);
  });

  it("lets a team member into a team-scoped read (the read itself decides)", () => {
    const gate = readsGate({
      reads: [procedure({ access: [widget.read], instanceAccess: { by: "listFilter" } })],
    });
    expect(passes(gate, principal())).toBe(false);
    expect(passes(gate, guest)).toBe(false);
    expect(passes(gate, principal({ isInAnyTeam: true }))).toBe(true);
    expect(passes(gate, principal({ accessRules: ["demo.widget.read"] }))).toBe(true);
  });

  it("needs every declared read", () => {
    const gate = readsGate({
      reads: [
        procedure({ userType: "public" }),
        procedure({ access: [widget.read], instanceAccess: { by: "global" } }),
      ],
    });
    expect(passes(gate, guest)).toBe(false);
    expect(passes(gate, principal({ accessRules: ["demo.widget.read"] }))).toBe(true);
  });
});
