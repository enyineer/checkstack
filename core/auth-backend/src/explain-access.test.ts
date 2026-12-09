import { describe, expect, it } from "bun:test";
import {
  evaluateAccess,
  type CapabilityDefinition,
  type ObjectAccessAction,
  type ObjectTuple,
} from "@checkstack/common";
import {
  canExplainPrincipal,
  explainCapability,
  explainObjectAccess,
  explainProcedure,
  explainRuleHeld,
  type ExplainedPrincipal,
  type ExplainLoaders,
  type ExplainObject,
} from "./explain-access";

const team = (id: string, relation: string): ObjectTuple => ({
  relation,
  subjectType: "team",
  subjectId: id,
});
const PRIVATE: ObjectTuple = {
  relation: "private",
  subjectType: "public",
  subjectId: "*",
};

const teamNames = new Map([
  ["t-pay", "Payments"],
  ["t-web", "Web"],
]);

function principal(overrides: Partial<ExplainedPrincipal> = {}): ExplainedPrincipal {
  return {
    type: "user",
    label: "Alice",
    roles: [],
    teams: [],
    ...overrides,
  };
}

const reader = (rules: string[]) => [
  { id: "viewer", name: "Viewer", rules },
];

function incidentObject({
  tuples = [],
  parents,
  kind = "operational",
}: {
  tuples?: ObjectTuple[];
  parents?: Array<{ id: string; name: string; tuples: ObjectTuple[] }>;
  kind?: "operational" | "configuration";
} = {}): ExplainObject {
  return {
    objectType: "incident.incident",
    objectId: "inc-1",
    label: 'incident "DB down"',
    tuples,
    inherited: parents ? { kind, parents } : undefined,
  };
}

const explain = ({
  p,
  object,
  action,
  ruleId = "incident.incident.read",
}: {
  p: ExplainedPrincipal;
  object: ExplainObject;
  action: ObjectAccessAction;
  ruleId?: string;
}) =>
  explainObjectAccess({ principal: p, object, action, ruleId, teamNames });

describe("explainObjectAccess: the verdict is the engine's verdict", () => {
  // Every combination of facts: the explanation must agree with evaluateAccess.
  const cases: Array<{
    name: string;
    tuples: ObjectTuple[];
    parents?: Array<{ id: string; name: string; tuples: ObjectTuple[] }>;
    kind?: "operational" | "configuration";
  }> = [
    { name: "public, no grants", tuples: [] },
    { name: "private, no grants", tuples: [PRIVATE] },
    { name: "direct viewer", tuples: [team("t-pay", "viewer")] },
    { name: "direct editor, private", tuples: [PRIVATE, team("t-pay", "editor")] },
    {
      name: "inherited responder",
      tuples: [],
      parents: [{ id: "s1", name: "Checkout", tuples: [team("t-pay", "responder")] }],
    },
    {
      name: "inherited, all parents private",
      tuples: [],
      parents: [
        { id: "s1", name: "A", tuples: [PRIVATE, team("t-pay", "viewer")] },
        { id: "s2", name: "B", tuples: [PRIVATE] },
      ],
    },
    {
      name: "configuration needs every system",
      tuples: [],
      kind: "configuration",
      parents: [
        { id: "s1", name: "A", tuples: [team("t-pay", "editor")] },
        { id: "s2", name: "B", tuples: [] },
      ],
    },
  ];
  const actions: ObjectAccessAction[] = ["read", "operate", "manage", "share"];

  for (const c of cases) {
    for (const action of actions) {
      for (const hasRule of [true, false]) {
        for (const inTeam of [true, false]) {
          it(`${c.name} / ${action} / rule=${hasRule} / member=${inTeam}`, () => {
            const p = principal({
              roles: hasRule ? reader(["incident.incident.read", "incident.incident.operate", "incident.incident.manage"]) : [],
              teams: inTeam ? [{ id: "t-pay", name: "Payments" }] : [],
            });
            const object = incidentObject({
              tuples: c.tuples,
              parents: c.parents,
              kind: c.kind,
            });
            const ruleId = `incident.incident.${action === "share" ? "manage" : action}`;
            const out = explain({ p, object, action, ruleId });
            const expected = evaluateAccess({
              tuples: c.tuples,
              userTeamIds: inTeam ? ["t-pay"] : [],
              action,
              hasGlobalAccess: hasRule,
              inherited: c.parents
                ? { kind: c.kind ?? "operational", parents: c.parents }
                : undefined,
            });
            expect(out.allowed).toBe(expected);
            // A denial always says how to fix it; an allow never does.
            expect(Boolean(out.missing)).toBe(!expected);
            expect(out.sources.length > 0).toBe(expected);
          });
        }
      }
    }
  }
});

describe("explainObjectAccess: the story", () => {
  it("names the role that allows a public read", () => {
    const out = explain({
      p: principal({ roles: reader(["incident.incident.read"]) }),
      object: incidentObject(),
      action: "read",
    });
    expect(out.allowed).toBe(true);
    expect(out.sources[0]).toMatchObject({ kind: "role", label: "Role Viewer" });
  });

  it("explains an inherited allow through the system", () => {
    const out = explain({
      p: principal({ teams: [{ id: "t-pay", name: "Payments" }] }),
      object: incidentObject({
        parents: [{ id: "s1", name: "Checkout", tuples: [team("t-pay", "responder")] }],
      }),
      action: "operate",
    });
    expect(out.allowed).toBe(true);
    expect(out.sources[0]).toMatchObject({ kind: "inherited" });
    expect(out.sources[0]!.detail).toContain("Checkout");
    expect(out.sources[0]!.detail).toContain("Responder");
  });

  it("explains a private block even when a role grants the rule", () => {
    const out = explain({
      p: principal({ roles: reader(["incident.incident.read"]) }),
      object: incidentObject({
        parents: [{ id: "s1", name: "Secret", tuples: [PRIVATE] }],
      }),
      action: "read",
    });
    expect(out.allowed).toBe(false);
    expect(out.blockers.map((b) => b.kind)).toContain("private");
    expect(out.missing?.cheapestFix).toContain("Viewer");
    expect(out.missing?.cheapestFix).toContain("Secret");
  });

  it("explains why configuration needs every system", () => {
    const out = explain({
      p: principal({ teams: [{ id: "t-pay", name: "Payments" }] }),
      object: incidentObject({
        kind: "configuration",
        parents: [
          { id: "s1", name: "A", tuples: [team("t-pay", "editor")] },
          { id: "s2", name: "B", tuples: [] },
        ],
      }),
      action: "manage",
      ruleId: "incident.incident.manage",
    });
    expect(out.allowed).toBe(false);
    expect(out.blockers.map((b) => b.kind)).toContain("not-all-systems");
    expect(out.blockers.find((b) => b.kind === "not-all-systems")!.detail).toContain("B");
  });

  it("a guest is allowed through the Anonymous role on a public object", () => {
    const out = explain({
      p: principal({
        type: "guest",
        label: "Guests",
        roles: [{ id: "anonymous", name: "Anonymous", rules: ["incident.incident.read"] }],
      }),
      object: incidentObject(),
      action: "read",
    });
    expect(out.allowed).toBe(true);
    expect(out.sources[0]!.kind).toBe("public");
  });

  it("a guest is blocked from a private object and told so", () => {
    const out = explain({
      p: principal({
        type: "guest",
        label: "Guests",
        roles: [{ id: "anonymous", name: "Anonymous", rules: ["incident.incident.read"] }],
      }),
      object: incidentObject({ tuples: [PRIVATE] }),
      action: "read",
    });
    expect(out.allowed).toBe(false);
    expect(out.blockers[0]!.kind).toBe("private");
  });

  it("a team principal is explained by its roles, not by rules", () => {
    const out = explain({
      p: principal({
        type: "team",
        label: "Team Payments",
        teams: [{ id: "t-pay", name: "Payments" }],
      }),
      object: incidentObject({
        parents: [{ id: "s1", name: "Checkout", tuples: [team("t-pay", "viewer")] }],
      }),
      action: "operate",
    });
    expect(out.allowed).toBe(false);
    expect(out.blockers.map((b) => b.kind)).toContain("no-role");
    expect(out.missing?.cheapestFix).toContain("Responder");
  });
});

describe("explainRuleHeld and explainCapability", () => {
  const capability = {
    id: "incident.respond",
    title: "Respond to incidents",
    level: "operate",
    ruleIds: ["incident.incident.operate"],
    publicSafe: false,
  } as unknown as CapabilityDefinition;

  it("allows when a role grants the rule, naming the role", () => {
    const out = explainRuleHeld({
      principal: principal({ roles: reader(["incident.incident.operate"]) }),
      ruleId: "incident.incident.operate",
    });
    expect(out.allowed).toBe(true);
    expect(out.sources[0]!.label).toBe("Role Viewer");
  });

  it("the admin wildcard grants every rule", () => {
    const out = explainRuleHeld({
      principal: principal({ roles: [{ id: "admin", name: "Admin", rules: ["*"] }] }),
      ruleId: "anything.at.all",
    });
    expect(out.allowed).toBe(true);
    expect(out.sources[0]!.detail).toContain("every rule");
  });

  it("a higher level grants the lower one", () => {
    const out = explainRuleHeld({
      principal: principal({ roles: reader(["incident.incident.manage"]) }),
      ruleId: "incident.incident.read",
    });
    expect(out.allowed).toBe(true);
  });

  it("denies a capability the role lacks and suggests the fix", () => {
    const out = explainCapability({ principal: principal(), capability });
    expect(out.allowed).toBe(false);
    expect(out.missing?.cheapestFix).toContain("Respond to incidents");
  });

  it("allows a capability whose rules are all granted", () => {
    const out = explainCapability({
      principal: principal({ roles: reader(["incident.incident.operate"]) }),
      capability,
    });
    expect(out.allowed).toBe(true);
  });

  it("a guest cannot hold a capability that is not guest-safe", () => {
    const out = explainCapability({
      principal: principal({
        type: "guest",
        label: "Guests",
        roles: [{ id: "anonymous", name: "Anonymous", rules: ["incident.incident.operate"] }],
      }),
      capability,
    });
    expect(out.allowed).toBe(false);
    expect(out.blockers[0]!.kind).toBe("other");
  });

  it("a team holds no capability", () => {
    const out = explainCapability({
      principal: principal({ type: "team", label: "Team Payments" }),
      capability,
    });
    expect(out.allowed).toBe(false);
  });
});

describe("explainProcedure", () => {
  const object = incidentObject({
    parents: [{ id: "s1", name: "Checkout", tuples: [team("t-pay", "responder")] }],
  });
  const loaders: ExplainLoaders = {
    loadObject: async () => ({ object, teamNames }),
    hasAnyTypeGrant: async () => false,
    ruleTitle: () => undefined,
  };
  const member = principal({ teams: [{ id: "t-pay", name: "Payments" }] });

  it("allows an idParam procedure through the inherited role", async () => {
    const out = await explainProcedure({
      principal: member,
      procedure: {
        name: "incident.resolveIncident",
        userType: "authenticated",
        ruleIds: ["incident.incident.operate"],
        gate: {
          kind: "idParam",
          objectType: "incident.incident",
          action: "operate",
          resourceId: "inc-1",
        },
      },
      loaders,
    });
    expect(out.allowed).toBe(true);
  });

  it("denies a manage procedure for a responder", async () => {
    const out = await explainProcedure({
      principal: member,
      procedure: {
        name: "incident.updateIncident",
        userType: "authenticated",
        ruleIds: ["incident.incident.manage"],
        gate: {
          kind: "idParam",
          objectType: "incident.incident",
          action: "manage",
          resourceId: "inc-1",
        },
      },
      loaders,
    });
    expect(out.allowed).toBe(false);
    expect(out.missing?.cheapestFix).toContain("Editor");
  });

  it("asks for the id when an object procedure is explained without input", async () => {
    const out = await explainProcedure({
      principal: member,
      procedure: {
        name: "incident.updateIncident",
        userType: "authenticated",
        ruleIds: ["incident.incident.manage"],
        gate: {
          kind: "idParam",
          objectType: "incident.incident",
          action: "manage",
        },
      },
      loaders,
    });
    expect(out.allowed).toBe(false);
    expect(out.summary).toContain("Pass the");
  });

  it("allows a create through the parent role", async () => {
    const out = await explainProcedure({
      principal: member,
      procedure: {
        name: "incident.createIncident",
        userType: "authenticated",
        ruleIds: ["incident.incident.operate"],
        gate: {
          kind: "create",
          objectType: "incident.incident",
          action: "manage",
          parentType: "incident.incident",
          parentAction: "operate",
          parentIds: ["inc-1"],
        },
      },
      loaders,
    });
    expect(out.allowed).toBe(true);
  });

  it("rejects a guest on a non-public procedure", async () => {
    const out = await explainProcedure({
      principal: principal({ type: "guest", label: "Guests" }),
      procedure: {
        name: "incident.updateIncident",
        userType: "authenticated",
        ruleIds: ["incident.incident.manage"],
      },
      loaders,
    });
    expect(out.allowed).toBe(false);
    expect(out.blockers[0]!.label).toBe("Sign-in required");
  });

  it("needs only the global rule for a global procedure", async () => {
    const out = await explainProcedure({
      principal: principal({ roles: reader(["auth.users.read"]) }),
      procedure: {
        name: "auth.getUsers",
        userType: "user",
        ruleIds: ["auth.users.read"],
        gate: { kind: "global", objectType: "auth.users", action: "read" },
      },
      loaders,
    });
    expect(out.allowed).toBe(true);
  });
});

describe("canExplainPrincipal (delegation)", () => {
  const admin = ["auth.roles.read", "auth.users.read", "auth.teams.read"];
  const base = { isService: false, callerRules: [] as string[] };

  it("anyone may explain themselves", () => {
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        principal: { type: "user", id: "u1" },
      }),
    ).toBe(true);
  });

  it("nobody may explain another user without read permissions", () => {
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        principal: { type: "user", id: "u2" },
      }),
    ).toBe(false);
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        callerRules: ["auth.users.read"],
        principal: { type: "user", id: "u2" },
      }),
    ).toBe(false);
  });

  it("a caller with roles and users read may explain another user", () => {
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        callerRules: admin,
        principal: { type: "user", id: "u2" },
      }),
    ).toBe(true);
  });

  it("teams need teams read; roles and guests need roles read only", () => {
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        callerRules: ["auth.roles.read"],
        principal: { type: "team", id: "t1" },
      }),
    ).toBe(false);
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        callerRules: ["auth.roles.read"],
        principal: { type: "role", id: "r1" },
      }),
    ).toBe(true);
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "u1",
        callerRules: ["auth.roles.read"],
        principal: { type: "guest" },
      }),
    ).toBe(true);
  });

  it("the wildcard admin and a service may explain anyone", () => {
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "a",
        callerRules: ["*"],
        principal: { type: "team", id: "t1" },
      }),
    ).toBe(true);
    expect(
      canExplainPrincipal({
        ...base,
        isService: true,
        callerId: undefined,
        principal: { type: "user", id: "u2" },
      }),
    ).toBe(true);
  });

  it("an application may not explain a user that merely shares its id shape", () => {
    expect(
      canExplainPrincipal({
        ...base,
        callerId: "app-1",
        principal: { type: "user", id: "u9" },
      }),
    ).toBe(false);
  });
});
