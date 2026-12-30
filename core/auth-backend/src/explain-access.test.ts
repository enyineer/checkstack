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
  type RuleContext,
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
    expect(out.sources[0]!.detail).toContain("allows everything");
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
    hasCreateGrant: async () => false,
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

  it("allows a create only with a create grant, its own type's or an accepted one", async () => {
    const create = (granted: string[]) =>
      explainProcedure({
        principal: member,
        procedure: {
          name: "catalog.createGroup",
          userType: "authenticated",
          ruleIds: ["catalog.group.manage"],
          gate: {
            kind: "create",
            objectType: "catalog.group",
            action: "manage",
            alsoAcceptCreatorOf: ["catalog.system"],
          },
        },
        loaders: {
          ...loaders,
          // A role on an existing object is not a create grant.
          hasAnyTypeGrant: async () => true,
          hasCreateGrant: async ({ objectType }) => granted.includes(objectType),
        },
      });
    expect((await create([])).allowed).toBe(false);
    expect((await create(["catalog.group"])).allowed).toBe(true);
    expect((await create(["catalog.system"])).allowed).toBe(true);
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


describe("advice wording per principal kind (no raw rule ids, no impossible advice)", () => {
  const RULE = "incident.incident.read";
  const context: RuleContext = {
    title: "View incidents",
    capability: {
      id: "incident.view",
      title: "View incidents",
      level: "view",
      publicSafe: true,
    },
    guestPresets: ["Status overview"],
  };
  const guest = principal({ type: "guest", label: "Guests", roles: [] });
  const object = incidentObject();

  const explain = (p: ExplainedPrincipal, ruleContext: RuleContext = context) =>
    explainObjectAccess({
      principal: p,
      object,
      action: "read",
      ruleId: RULE,
      ruleContext,
      teamNames,
    });

  const textOf = (out: ReturnType<typeof explain>) =>
    [
      out.summary,
      ...out.blockers.flatMap((b) => [b.label, b.detail]),
      ...out.sources.flatMap((x) => [x.label, x.detail]),
      ...(out.missing?.options.flatMap((o) => [o.label, o.detail]) ?? []),
      out.missing?.cheapestFix ?? "",
    ].join("\n");

  it("a guest is told to enable the capability on Guest access, naming the guest goal", () => {
    const out = explain(guest);
    expect(out.allowed).toBe(false);
    const text = textOf(out);
    expect(out.missing?.cheapestFix).toContain("Settings > Visitors");
    expect(out.missing?.cheapestFix).toContain("View incidents");
    expect(out.missing?.cheapestFix).toContain("Status overview");
    expect(text).not.toContain("custom role");
    expect(text).not.toContain("preset role");
    expect(text).not.toContain("Assign");
    expect(text).not.toContain("No role of");
    expect(text).not.toContain(RULE);
    expect(out.summary).toContain("is not turned on for visitors");
  });

  it("keeps rule ids in the Advanced detail only", () => {
    const out = explain(guest);
    const advanced = [
      ...out.blockers.map((b) => b.advanced),
      ...(out.missing?.options.map((o) => o.advanced) ?? []),
    ].join("\n");
    expect(advanced).toContain(RULE);
  });

  it("a guest capability that is not guest-safe is declared unavailable", () => {
    const out = explain(guest, {
      ...context,
      capability: { ...context.capability!, publicSafe: false },
    });
    expect(out.missing?.options[0]!.label).toBe("Not possible for visitors");
    expect(out.missing?.cheapestFix).toContain("Only people who are signed in");
  });

  it("a guest on a private object is told it can never reach it", () => {
    const out = explainObjectAccess({
      principal: guest,
      object: incidentObject({ tuples: [PRIVATE] }),
      action: "read",
      ruleId: RULE,
      ruleContext: context,
      teamNames,
    });
    expect(out.allowed).toBe(false);
    expect(out.missing?.cheapestFix).toContain("private");
    expect(out.missing?.cheapestFix).not.toContain("Give a team");
  });

  it("a user is told to give a role that includes the capability and which preset has it", () => {
    const out = explain(principal());
    const roleOption = out.missing?.options.find(
      (o) => o.label === "Give a role that includes it",
    );
    expect(roleOption?.detail).toContain("Alice");
    expect(roleOption?.detail).toContain("Viewer role");
    expect(textOf(out)).not.toContain(RULE);
    expect(out.summary).toContain("has no role that includes");
  });

  it("an application reads like a user, never like a guest", () => {
    const out = explain(principal({ type: "application", label: "Application ci" }));
    expect(textOf(out)).toContain("Application ci");
    expect(textOf(out)).not.toMatch(/visitor|guest/i);
  });

  it("a role is told to add the capability to itself", () => {
    const out = explain(principal({ type: "role", label: "Role Auditor" }));
    const option = out.missing?.options.find((o) => o.label === "Add it to the role");
    expect(option?.detail).toBe('Add "View incidents" to Role Auditor.');
    expect(out.summary).toContain("Role Auditor does not include");
  });

  it("a team is pointed at team roles, not a global permission", () => {
    const out = explain(principal({ type: "team", label: "Team Web", teams: [{ id: "t-web", name: "Web" }] }));
    expect(out.missing?.cheapestFix).toContain("Give team Web");
    expect(textOf(out)).not.toContain(RULE);
  });

  it("explainRuleHeld on a team says teams hold no permissions, without a rule id", () => {
    const out = explainRuleHeld({
      principal: principal({ type: "team", label: "Team Web" }),
      ruleId: RULE,
      ruleContext: context,
    });
    expect(textOf(out)).not.toContain(RULE);
    expect(out.missing?.cheapestFix).toContain("View incidents");
  });

  it("explainCapability advises a guest to enable a guest-safe capability on Guest access", () => {
    const out = explainCapability({
      principal: guest,
      capability: {
        id: "incident.view",
        title: "View incidents",
        level: "view",
        ruleIds: [RULE],
        publicSafe: true,
      } as unknown as CapabilityDefinition,
      guestPresets: ["Status overview"],
    });
    expect(out.allowed).toBe(false);
    expect(out.missing?.cheapestFix).toContain("Settings > Visitors");
    expect(out.missing?.cheapestFix).toContain("Status overview");
    expect(textOf(out)).not.toContain(RULE);
    expect(out.blockers[0]!.advanced).toContain(RULE);
  });

  it("explainCapability for a user names the preset at the capability's level", () => {
    const out = explainCapability({
      principal: principal(),
      capability: {
        id: "incident.respond",
        title: "Respond to incidents",
        level: "operate",
        ruleIds: ["incident.incident.operate"],
        publicSafe: false,
      } as unknown as CapabilityDefinition,
    });
    expect(out.missing?.cheapestFix).toContain("Responder role");
    expect(out.missing?.cheapestFix).not.toContain("incident.incident.operate");
  });
});
