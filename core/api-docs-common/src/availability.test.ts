import { describe, expect, it } from "bun:test";
import { endpointAvailability, type CallerAccess, type EndpointGate } from "./availability";

const empty = new Set<string>();
const caller = (over: Partial<CallerAccess> = {}): CallerAccess => ({
  grantedRules: [],
  creatableTypes: empty,
  accessibleTypes: { read: empty, operate: empty, manage: empty },
  ...over,
});
const types = (...t: string[]) => new Set(t);

const idParam: EndpointGate = {
  kind: "idParam",
  ruleId: "catalog.system.manage",
  objectType: "catalog.system",
  action: "manage",
};
const create: EndpointGate = {
  kind: "create",
  ruleId: "catalog.system.manage",
  objectType: "catalog.system",
  action: "manage",
};
const verdict = (gate: EndpointGate, c: CallerAccess, userType = "authenticated") =>
  endpointAvailability({ gate, userType, caller: c });

describe("endpointAvailability: per-object (idParam)", () => {
  it("global-rule holder", () => {
    const v = verdict(idParam, caller({ grantedRules: ["catalog.system.manage"] }));
    expect(v).toMatchObject({ available: true, via: "global-rule" });
  });
  it("a higher global level satisfies a lower rule", () => {
    const read: EndpointGate = { ...idParam, ruleId: "catalog.system.read", action: "read" };
    expect(verdict(read, caller({ grantedRules: ["catalog.system.manage"] })).available).toBe(true);
  });
  it("team-grant only (no global rule) is available on some instance", () => {
    const v = verdict(
      idParam,
      caller({ accessibleTypes: { read: empty, operate: empty, manage: types("catalog.system") } }),
    );
    expect(v).toMatchObject({ available: true, via: "team-grant" });
    expect(v.reason).toContain("catalog.system");
  });
  it("a read-only team grant does not unlock a manage endpoint", () => {
    expect(
      verdict(idParam, caller({ accessibleTypes: { read: types("catalog.system"), operate: empty, manage: empty } })).available,
    ).toBe(false);
  });
  it("neither", () => {
    expect(verdict(idParam, caller()).available).toBe(false);
  });
});

describe("endpointAvailability: create", () => {
  it("creator grant (type-wide) is available", () => {
    expect(verdict(create, caller({ creatableTypes: types("catalog.system") }))).toMatchObject({
      available: true,
      via: "creator-grant",
    });
  });
  it("a role on one object does not allow creating another", () => {
    const editor = caller({
      accessibleTypes: { read: types("catalog.system"), operate: types("catalog.system"), manage: types("catalog.system") },
    });
    expect(verdict(create, editor).available).toBe(false);
  });
  it("a sibling creator grant counts", () => {
    const gate: EndpointGate = { ...create, objectType: "catalog.group", alsoAcceptCreatorOf: ["catalog.system"] };
    expect(verdict(gate, caller({ creatableTypes: types("catalog.system") })).via).toBe("creator-grant");
  });
  it("a parent-gated create is unlocked by a team role on the parent", () => {
    const gate: EndpointGate = {
      kind: "create",
      ruleId: "incident.incident.manage",
      objectType: "incident.incident",
      action: "manage",
      parentType: "catalog.system",
      parentAction: "operate",
      parentRuleId: "catalog.system.operate",
    };
    expect(
      verdict(gate, caller({ accessibleTypes: { read: empty, operate: types("catalog.system"), manage: empty } })),
    ).toMatchObject({ available: true, via: "team-grant" });
    expect(verdict(gate, caller({ grantedRules: ["catalog.system.operate"] })).via).toBe("global-rule");
    expect(verdict(gate, caller()).available).toBe(false);
  });
});

describe("endpointAvailability: other modes", () => {
  it("global-only endpoints ignore team grants", () => {
    const gate: EndpointGate = { kind: "global", ruleId: "queue.settings.manage", objectType: "queue.settings", action: "manage" };
    const teamOnly = caller({ accessibleTypes: { read: empty, operate: empty, manage: types("queue.settings") } });
    expect(verdict(gate, teamOnly).available).toBe(false);
    expect(verdict(gate, caller({ grantedRules: ["*"] })).available).toBe(true);
  });
  it("typeScoped accepts any team grant or creator grant of the type", () => {
    const gate: EndpointGate = { kind: "typeScoped", ruleId: "healthcheck.healthcheck.manage", objectType: "healthcheck.healthcheck", action: "manage" };
    expect(verdict(gate, caller({ creatableTypes: types("healthcheck.healthcheck") })).available).toBe(true);
    expect(verdict(gate, caller()).available).toBe(false);
  });
  it("parentScope needs the own role and the parent role", () => {
    const gate: EndpointGate = {
      kind: "parentScope",
      ruleId: "incident.incident.read",
      objectType: "catalog.system",
      action: "read",
      parentRuleId: "catalog.system.read",
      parentAction: "read",
    };
    const readGrant = caller({ accessibleTypes: { read: types("catalog.system"), operate: empty, manage: empty } });
    expect(verdict(gate, readGrant).available).toBe(true);
    expect(verdict(gate, caller()).available).toBe(false);
  });
  it("open and unrestricted endpoints are available; service endpoints never are", () => {
    expect(verdict({ kind: "open" }, caller()).via).toBe("open");
    expect(verdict({ kind: "none" }, caller()).via).toBe("unrestricted");
    expect(verdict({ kind: "none" }, caller(), "service").available).toBe(false);
  });
});
