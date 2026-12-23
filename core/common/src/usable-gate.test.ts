import { describe, expect, it, spyOn } from "bun:test";
import { defineResource } from "./access-utils";
import type { InstanceAccess } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import { isUsableGateSatisfied, planUsableGate } from "./usable-gate";

const access = defineResource({ plugin: { pluginId: "demo" }, id: "widget", label: "Widget", labelPlural: "Widgets", levels: { read: { description: "read" }, operate: { description: "operate" }, manage: { description: "manage" } } }).rules;

function proc({
  rule,
  instanceAccess,
}: {
  rule: typeof access.read;
  instanceAccess?: InstanceAccess;
}): ProcedureWithMeta {
  return {
    "~orpc": {
      meta: {
        userType: "authenticated",
        operationType: "mutation",
        access: [rule],
        instanceAccess,
      },
    },
  };
}

const createProc = proc({ rule: access.manage, instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" } });
const listProc = proc({ rule: access.read, instanceAccess: { by: "listFilter" } });
const respondProc = proc({ rule: access.operate, instanceAccess: { by: "id", idParam: "id" } });
const globalOnly = proc({ rule: access.manage });

describe("usable gate: the four principal kinds", () => {
  it("global rule holder", () => {
    const plan = planUsableGate({ procedure: listProc });
    expect(
      isUsableGateSatisfied({ plan, grantedRuleIds: ["demo.widget.read"], team: {} }),
    ).toBe(true);
  });

  it("team grant holder only (viewer on one object)", () => {
    const plan = planUsableGate({ procedure: listProc });
    expect(plan.team).toMatchObject({ kind: "types", action: "read", objectGrantsOnly: true });
    expect(
      isUsableGateSatisfied({
        plan,
        grantedRuleIds: [],
        team: { accessibleTypes: ["demo.widget"] },
      }),
    ).toBe(true);
  });

  it("neither a rule nor a grant", () => {
    for (const procedure of [listProc, respondProc, createProc, globalOnly]) {
      const plan = planUsableGate({ procedure });
      expect(
        isUsableGateSatisfied({
          plan,
          grantedRuleIds: [],
          team: { accessibleTypes: ["demo.other"], canCreate: false },
        }),
      ).toBe(false);
    }
  });

  it("team creator grant (create capability)", () => {
    const plan = planUsableGate({ procedure: createProc });
    expect(plan.team.kind).toBe("create");
    expect(
      isUsableGateSatisfied({ plan, grantedRuleIds: [], team: { canCreate: true } }),
    ).toBe(true);
  });

  it("a global-only procedure ignores team answers", () => {
    const plan = planUsableGate({ procedure: globalOnly });
    expect(plan.team.kind).toBe("none");
    expect(
      isUsableGateSatisfied({
        plan,
        grantedRuleIds: [],
        team: { accessibleTypes: ["demo.widget"], canCreate: true },
      }),
    ).toBe(false);
  });

  it("a responder grant satisfies an operate gate on any object", () => {
    const plan = planUsableGate({ procedure: respondProc });
    expect(plan.team).toMatchObject({ kind: "types", action: "operate" });
    expect(
      isUsableGateSatisfied({ plan, grantedRuleIds: [], team: { accessibleTypes: ["demo.widget"] } }),
    ).toBe(true);
  });
});

describe("usable gate: a procedure with no access rule", () => {
  const personal: ProcedureWithMeta = {
    "~orpc": {
      meta: { userType: "user", operationType: "query", access: [] },
    },
  };

  it("is open to every signed-in user (personal features)", () => {
    const plan = planUsableGate({ procedure: personal });
    expect(plan.anyUser).toBe(true);
    expect(
      isUsableGateSatisfied({ plan, grantedRuleIds: [], team: {} }),
    ).toBe(true);
  });
});

describe("usable gate: a missing or malformed gate", () => {
  it("is never usable and never throws", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    for (const broken of [undefined, {}, { "~orpc": {} }]) {
      const plan = planUsableGate({ procedure: broken as unknown as ProcedureWithMeta });
      expect(plan.unusable).toBe(true);
      expect(
        isUsableGateSatisfied({ plan, grantedRuleIds: ["demo.widget.manage"], team: { canCreate: true } }),
      ).toBe(false);
    }
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
