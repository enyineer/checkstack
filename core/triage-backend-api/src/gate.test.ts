import { describe, expect, it, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { defineAccessRule } from "@checkstack/common";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import {
  createGuestPrincipal,
  createSystemAccessResolver,
  filterAccessibleIds,
  gateSources,
  GUEST_PRINCIPAL_ID,
  isGuestPrincipal,
  principalGrantedRuleIds,
  type GateInput,
  type SystemAccessResolver,
} from "./gate";

/**
 * Behavioral drift guard for the handler-enforced per-source gate behind
 * `triage.getIssues` / `getIssueCount` (rlac.md). The contract's `accessNote`
 * states exactly what these cases pin.
 */

const hcRule = defineAccessRule({ plugin: { pluginId: "healthcheck" }, label: "Status", labelPlural: "Statuses", resource: "status", level: "read", description: "status" });
const logRule = defineAccessRule({ plugin: { pluginId: "logstream" }, label: "Stream", labelPlural: "Streams", resource: "stream", level: "read", description: "streams" });

const d = (systemId: string, gateResourceId?: string): TriageIssueDraft => ({
  systemId,
  dedupeKey: systemId,
  severity: "error",
  title: "x",
  ...(gateResourceId ? { gateResourceId } : {}),
});

const inputs: GateInput[] = [
  { sourceId: "healthcheck", accessRule: hcRule, drafts: [d("s1"), d("s2")] },
  {
    sourceId: "logstream",
    accessRule: logRule,
    drafts: [d("s1", "stream-1"), d("s2", "stream-2")],
  },
];

const globalUser: AuthUser = {
  type: "user",
  id: "u-global",
  accessRules: ["healthcheck.status.read", "logstream.stream.read"],
};
const teamUser: AuthUser = { type: "user", id: "u-team", accessRules: [] };
const app: AuthUser = {
  type: "application",
  id: "app",
  name: "bot",
  accessRules: [],
};
const service: AuthUser = { type: "service", pluginId: "ai" };

/** Grants: s1 on healthcheck.status, stream-2 on logstream.stream. */
function resolverWithGrants({
  privateIds = [],
}: { privateIds?: string[] } = {}): SystemAccessResolver & {
  calls: Array<{
    resourceType: string;
    systemIds: string[];
    hasGlobalAccess: boolean;
  }>;
} {
  const calls: Array<{
    resourceType: string;
    systemIds: string[];
    hasGlobalAccess: boolean;
  }> = [];
  const grants: Record<string, string[]> = {
    "healthcheck.status": ["s1"],
    "logstream.stream": ["stream-2"],
  };
  return {
    calls,
    accessibleSystemIds: mock(
      async ({
        resourceType,
        systemIds,
        hasGlobalAccess,
      }: {
        resourceType: string;
        systemIds: string[];
        hasGlobalAccess: boolean;
      }) => {
        calls.push({ resourceType, systemIds, hasGlobalAccess });
        // Auth answers a global holder with everything but private objects.
        if (hasGlobalAccess) {
          return systemIds.filter((id: string) => !privateIds.includes(id));
        }
        return systemIds.filter((id: string) =>
          grants[resourceType]?.includes(id),
        );
      },
    ),
  };
}

describe("principalGrantedRuleIds", () => {
  it("treats services as holding the wildcard", () => {
    expect(principalGrantedRuleIds(service)).toEqual(["*"]);
    expect(principalGrantedRuleIds(teamUser)).toEqual([]);
  });
});

describe("guest principal (anonymous visitor)", () => {
  it("is recognized, and no real user or service is", () => {
    expect(isGuestPrincipal(createGuestPrincipal({ accessRules: [] }))).toBe(
      true,
    );
    expect(isGuestPrincipal(globalUser)).toBe(false);
    expect(isGuestPrincipal(service)).toBe(false);
  });

  it("sees a source only when the Anonymous role holds its rule, never through team grants", async () => {
    const resolver = resolverWithGrants();
    const guest = createGuestPrincipal({
      accessRules: ["healthcheck.status.read"],
    });
    const out = await gateSources({ principal: guest, inputs, resolver });
    // healthcheck: the Anonymous role holds the rule. logstream: it does not.
    expect(out.map((r) => [r.sourceId, r.accessible, r.drafts.length])).toEqual(
      [
        ["healthcheck", true, 2],
        ["logstream", false, 0],
      ],
    );
    // A guest never triggers a team-grant lookup (the resolver would grant s1).
    expect(resolver.calls.every((call) => call.hasGlobalAccess)).toBe(true);
  });

  it("an Anonymous role without the rule sees nothing at all", async () => {
    const resolver = resolverWithGrants();
    const out = await gateSources({
      principal: createGuestPrincipal({ accessRules: [] }),
      inputs,
      resolver,
    });
    expect(out.every((r) => !r.accessible && r.drafts.length === 0)).toBe(true);
    expect(resolver.calls).toEqual([]);
  });

  it("filterAccessibleIds never resolves team grants for a guest", async () => {
    const resolver = resolverWithGrants();
    const none = await filterAccessibleIds({
      principal: createGuestPrincipal({ accessRules: [] }),
      accessRule: hcRule,
      ids: ["s1"],
      resolver,
    });
    expect(none).toEqual({ accessible: false, ids: [] });
    const all = await filterAccessibleIds({
      principal: createGuestPrincipal({
        accessRules: ["healthcheck.status.read"],
      }),
      accessRule: hcRule,
      ids: ["s1", "s2"],
      resolver,
    });
    expect(all).toEqual({ accessible: true, ids: ["s1", "s2"] });
    expect(resolver.calls.every((call) => call.hasGlobalAccess)).toBe(true);
  });
});

describe("gateSources", () => {
  it("hides team-private objects from a global rule holder and a guest, not from a service", async () => {
    const guest = createGuestPrincipal({
      accessRules: ["healthcheck.status.read"],
    });
    for (const [principal, seen] of [
      [globalUser, ["s2"]],
      [guest, ["s2"]],
      [service, ["s1", "s2"]],
    ] as const) {
      const resolver = resolverWithGrants({ privateIds: ["s1"] });
      const [health] = await gateSources({ principal, inputs, resolver });
      expect(health.accessible).toBe(true);
      expect(health.drafts.map((x) => x.systemId)).toEqual([...seen]);
      const filtered = await filterAccessibleIds({
        principal,
        accessRule: hcRule,
        ids: ["s1", "s2"],
        resolver,
      });
      expect(filtered).toEqual({ accessible: true, ids: [...seen] });
    }
  });

  it("the auth backed resolver answers a guest from the public objects only", async () => {
    const asked: string[] = [];
    const authClient = {
      listPrivateObjectIds: async ({ objectType }: { objectType: string }) => {
        asked.push(objectType);
        return ["secret"];
      },
      listAccessibleObjectIds: async () => {
        throw new Error("a guest has no grants to look up");
      },
    };
    const resolver = createSystemAccessResolver({
      forPlugin: () => authClient,
    } as unknown as RpcClient);
    const ask = (hasGlobalAccess: boolean) =>
      resolver.accessibleSystemIds({
        userId: GUEST_PRINCIPAL_ID,
        userType: "user",
        resourceType: "incident.incident",
        systemIds: ["open", "secret"],
        action: "read",
        hasGlobalAccess,
      });
    expect(await ask(true)).toEqual(["open"]);
    expect(await ask(false)).toEqual([]);
    expect(asked).toEqual(["incident.incident"]);
  });

  it("global rule holder: sees every system that is not private", async () => {
    const resolver = resolverWithGrants();
    const out = await gateSources({ principal: globalUser, inputs, resolver });
    expect(out.map((r) => [r.sourceId, r.accessible, r.drafts.length])).toEqual(
      [
        ["healthcheck", true, 2],
        ["logstream", true, 2],
      ],
    );
    expect(resolver.calls.every((call) => call.hasGlobalAccess)).toBe(true);
  });

  it("service principal: sees everything", async () => {
    const resolver = resolverWithGrants();
    const out = await gateSources({ principal: service, inputs, resolver });
    expect(out.every((r) => r.accessible && r.drafts.length === 2)).toBe(true);
    expect(resolver.calls).toEqual([]);
  });

  it("team-grant holder: only granted systems / streams, one lookup per type", async () => {
    const resolver = resolverWithGrants();
    const out = await gateSources({ principal: teamUser, inputs, resolver });
    expect(out[0]).toMatchObject({ sourceId: "healthcheck", accessible: true });
    expect(out[0].drafts.map((x) => x.systemId)).toEqual(["s1"]);
    // Stream sources gate on the stream id, not the system id.
    expect(out[1].drafts.map((x) => x.gateResourceId)).toEqual(["stream-2"]);
    expect(resolver.calls.map((c) => c.resourceType).toSorted()).toEqual([
      "healthcheck.status",
      "logstream.stream",
    ]);
  });

  it("applications are gated like users", async () => {
    const out = await gateSources({
      principal: app,
      inputs,
      resolver: resolverWithGrants(),
    });
    expect(out[0].drafts.map((x) => x.systemId)).toEqual(["s1"]);
  });

  it("neither global rule nor grant: source is inaccessible, nothing leaks", async () => {
    const resolver: SystemAccessResolver = {
      accessibleSystemIds: async () => [],
    };
    const out = await gateSources({ principal: teamUser, inputs, resolver });
    expect(out.map((r) => [r.accessible, r.drafts.length])).toEqual([
      [false, 0],
      [false, 0],
    ]);
  });

  it("a team user with a grant elsewhere on the type still reads the source (their objects are clear)", async () => {
    // Regression (UX critic H6): the team user's own check was healthy, every
    // current issue was on other teams' systems, and Home said
    // "not visible to you: Health checks".
    const asked: string[] = [];
    const resolver: SystemAccessResolver = {
      accessibleSystemIds: async () => [],
      hasAnyAccess: async ({ resourceType }) => {
        asked.push(resourceType);
        return resourceType === "healthcheck.status";
      },
    };
    const out = await gateSources({ principal: teamUser, inputs, resolver });
    expect(out.map((r) => [r.sourceId, r.accessible, r.drafts.length])).toEqual(
      [
        ["healthcheck", true, 0],
        ["logstream", false, 0],
      ],
    );
    expect(asked.toSorted()).toEqual([
      "healthcheck.status",
      "logstream.stream",
    ]);
  });

  it("never asks for type-wide access for a global holder, a guest or when a draft survived", async () => {
    const asked: string[] = [];
    const resolver = {
      ...resolverWithGrants(),
      hasAnyAccess: async ({ resourceType }: { resourceType: string }) => {
        asked.push(resourceType);
        return true;
      },
    };
    await gateSources({ principal: globalUser, inputs, resolver });
    await gateSources({
      principal: createGuestPrincipal({ accessRules: [] }),
      inputs,
      resolver,
    });
    await gateSources({ principal: teamUser, inputs, resolver });
    expect(asked).toEqual([]);
  });

  it("a globally clear source counts as checked for a team user", async () => {
    const out = await gateSources({
      principal: teamUser,
      inputs: [{ sourceId: "slo", accessRule: hcRule, drafts: [] }],
      resolver: resolverWithGrants(),
    });
    expect(out[0]).toEqual({ sourceId: "slo", accessible: true, drafts: [] });
  });

  it("a service without the wildcard semantics cannot exist; anonymous-like principals see nothing", async () => {
    // An application with no rules and a resolver that grants nothing.
    const out = await gateSources({
      principal: { type: "application", id: "a", name: "a" },
      inputs,
      resolver: { accessibleSystemIds: async () => [] },
    });
    expect(out.every((r) => !r.accessible)).toBe(true);
  });

  it("honors an explicit resourceType override", async () => {
    const resolver = resolverWithGrants();
    await gateSources({
      principal: teamUser,
      inputs: [
        {
          sourceId: "x",
          accessRule: hcRule,
          resourceType: "catalog.system",
          drafts: [d("s1")],
        },
      ],
      resolver,
    });
    expect(resolver.calls[0].resourceType).toBe("catalog.system");
  });
});

describe("filterAccessibleIds (task-source authz)", () => {
  const manageRule = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "manage", description: "x" });
  const resolver: SystemAccessResolver = {
    accessibleSystemIds: mock(
      async ({
        userId,
        resourceType,
        systemIds,
        action,
        hasGlobalAccess,
      }: {
        userId: string;
        resourceType: string;
        systemIds: string[];
        action: "read" | "operate" | "manage";
        hasGlobalAccess: boolean;
      }) =>
        hasGlobalAccess
          ? systemIds
          : userId === "u-team" &&
        resourceType === "incident.incident" &&
        action === "manage"
          ? systemIds.filter((id) => id === "i2")
          : [],
    ),
  };

  it("passes everything for a global-rule holder and a service", async () => {
    for (const principal of [
      { type: "user", id: "g", accessRules: ["incident.incident.manage"] },
      service,
    ] as AuthUser[]) {
      expect(
        await filterAccessibleIds({
          principal,
          accessRule: manageRule,
          ids: ["i1", "i2"],
          resolver,
        }),
      ).toEqual({ accessible: true, ids: ["i1", "i2"] });
    }
  });

  it("narrows a team user to its manage grants on the rule's type", async () => {
    expect(
      await filterAccessibleIds({
        principal: teamUser,
        accessRule: manageRule,
        ids: ["i1", "i2"],
        resolver,
      }),
    ).toEqual({ accessible: true, ids: ["i2"] });
  });

  it("is inaccessible for a user with no grant", async () => {
    expect(
      await filterAccessibleIds({
        principal: { type: "user", id: "other", accessRules: [] },
        accessRule: manageRule,
        ids: ["i1"],
        resolver,
      }),
    ).toEqual({ accessible: false, ids: [] });
  });
});

describe("a connected app's access token", () => {
  const connected = (grantedRules: string[]): AuthUser => ({
    type: "user",
    id: "u-team",
    accessRules: [],
    credential: {
      kind: "oauth-token",
      scopes: grantedRules,
      grantedRules,
      maxEffect: "read",
    },
  });

  it("uses its user's team roles only for the sources it was granted", async () => {
    const resolver = resolverWithGrants();
    const out = await gateSources({
      principal: connected(["healthcheck.status.read"]),
      inputs,
      resolver,
    });
    expect(out.map((r) => [r.sourceId, r.drafts.length])).toEqual([
      ["healthcheck", 1],
      ["logstream", 0],
    ]);
    expect(resolver.calls.map((call) => call.resourceType)).toEqual([
      "healthcheck.status",
    ]);
  });

  it("filterAccessibleIds answers nothing for a rule it was not granted", async () => {
    const ask = (grantedRules: string[]) =>
      filterAccessibleIds({
        principal: connected(grantedRules),
        accessRule: hcRule,
        ids: ["s1"],
        resolver: resolverWithGrants(),
      });
    expect((await ask([])).ids).toEqual([]);
    expect((await ask(["healthcheck.status.read"])).ids).toEqual(["s1"]);
  });
});
