import { describe, expect, it } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { entityKind } from "@checkstack/common";

import { lookupOf, sampleCatalog, fakeReader } from "./fake-target-providers";
import { createOutcomeRegistry } from "./outcome-registry";
import type { AutomationTargetProvider, TargetReader } from "@checkstack/automation-backend-api";
import { createCallerTargetReader } from "./target-reader";
import {
  collectTargetReadabilityIssues,
  collectTargetWarnings,
  targetIdKeys,
  unknownTargetMessage,
  unreadableTargetMessage,
} from "./target-save-checks";

/**
 * Behavioral drift guard for the handler-enforced save-time target RLAC
 * (rlac.md "Authz a mode can't express"): the verdict per principal kind is
 * pinned here. The caller's reader comes from `createCallerTargetReader`
 * (exactly what the router uses); the provider answers like catalog's does,
 * by the principal behind the reader's client.
 */

type Principal = "global" | "team" | "neither" | "service" | "app-global";

/** What each principal may read (by target id), like catalog's read scopes. */
const VISIBLE: Record<Principal, ReadonlySet<string> | "all"> = {
  global: "all",
  "app-global": "all",
  team: new Set(["g_pay", "s1", "s2", "s3"]),
  neither: new Set<string>(),
  service: "all",
};

const clientFor = (principal: Principal) =>
  ({ principal, forPlugin: () => ({}) }) as unknown as RpcClient;

const principalOf = (reader: TargetReader): Principal =>
  (reader.rpcClient as unknown as { principal: Principal }).principal;

/** Wrap a fake provider so assertReadable answers per principal. */
function principalAware(
  provider: AutomationTargetProvider,
): AutomationTargetProvider {
  return {
    ...provider,
    assertReadable: async ({ ids, reader }) => {
      const visible = VISIBLE[principalOf(reader)];
      return {
        unreadableIds:
          visible === "all" ? [] : ids.filter((id) => !visible.has(id)),
      };
    },
  };
}

const catalog = sampleCatalog();
const providers = lookupOf(Object.values(catalog).map((p) => principalAware(p)));

const readerFor = createCallerTargetReader({
  rpcClient: clientFor("service"),
  rpcClientAs: async () => clientFor("app-global"),
  rpcClientAsUser: async ({ userId }) => clientFor(userId as Principal),
});

const user = (id: Principal): AuthUser =>
  ({ type: "user", id, accessRules: [] }) as unknown as AuthUser;

const definition = (
  overrides: Partial<AutomationDefinition> = {},
): AutomationDefinition =>
  ({
    triggers: [
      {
        event: "healthcheck.system_becomes_unhealthy",
        target: { groups: ["g_pay"], exclude: { systems: ["s4"] } },
      },
    ],
    conditions: [
      {
        not: {
          outcome: {
            id: "maintenance.system_in_maintenance",
            target: { groups: ["g_web"] },
          },
        },
      },
    ],
    actions: [],
    ...overrides,
  }) as AutomationDefinition;

async function issuesFor(principal: AuthUser) {
  const reader = await readerFor(principal);
  if (!reader) throw new Error("no reader");
  return collectTargetReadabilityIssues({
    definition: definition(),
    providers,
    reader,
  });
}

describe("collectTargetReadabilityIssues (save-time target RLAC)", () => {
  it("allows a global rule holder every id", async () => {
    expect(await issuesFor(user("global"))).toEqual([]);
  });

  it("allows a team-grant holder the ids its team can read and denies the rest, one issue per id with its path", async () => {
    expect(await issuesFor(user("team"))).toEqual([
      {
        path: ["triggers", 0, "target", "exclude", "systems", 0],
        message: unreadableTargetMessage("systems", "s4"),
      },
      {
        path: ["conditions", 0, "not", "outcome", "target", "groups", 0],
        message: unreadableTargetMessage("groups", "g_web"),
      },
    ]);
  });

  it("denies a principal with neither a rule nor a grant every id", async () => {
    const issues = await issuesFor(user("neither"));
    expect(issues.map((i) => i.path.join("."))).toEqual([
      "triggers.0.target.groups.0",
      "triggers.0.target.exclude.systems.0",
      "conditions.0.not.outcome.target.groups.0",
    ]);
  });

  it("allows a trusted service (it keeps the trusted client)", async () => {
    expect(
      await issuesFor({ type: "service", pluginId: "x" } as unknown as AuthUser),
    ).toEqual([]);
  });

  it("checks an application caller as that application", async () => {
    expect(
      await issuesFor({ type: "application", id: "app" } as unknown as AuthUser),
    ).toEqual([]);
  });

  it("reports unknown ids, and tolerates unknown ids already stored (update)", async () => {
    const withUnknown = definition({
      conditions: [],
      triggers: [
        {
          event: "healthcheck.system_becomes_unhealthy",
          target: { groups: ["g_pay", "g_gone"] },
        },
      ],
    } as Partial<AutomationDefinition>);
    const reader = (await readerFor(user("global")))!;
    expect(
      await collectTargetReadabilityIssues({ definition: withUnknown, providers, reader }),
    ).toEqual([
      {
        path: ["triggers", 0, "target", "groups", 1],
        message: unknownTargetMessage("groups", "g_gone"),
      },
    ]);
    expect(
      await collectTargetReadabilityIssues({
        definition: withUnknown,
        providers,
        reader,
        tolerateUnknownIds: targetIdKeys(withUnknown),
      }),
    ).toEqual([]);
  });

  it("returns nothing for a definition without targets", async () => {
    const reader = (await readerFor(user("neither")))!;
    expect(
      await collectTargetReadabilityIssues({
        definition: definition({ triggers: [{ event: "x.y" }], conditions: [] } as Partial<AutomationDefinition>),
        providers,
        reader,
      }),
    ).toEqual([]);
  });
});

describe("collectTargetWarnings", () => {
  const registryWith = (instances: (systemIds: ReadonlyArray<string>) => string[]) => {
    const registry = createOutcomeRegistry();
    registry.register(
      {
        id: "system_becomes_unhealthy",
        shape: "state",
        domain: "health",
        label: "System goes down",
        conditionLabel: "System is down",
        entityKind: entityKind("health"),
        targetDimensions: ["systems", "groups", "environments", "teams"],
        latestInstanceFor: async ({ systemId }) => systemId,
        holds: () => true,
        anchor: ({ entityId }) => ({ systemIds: [entityId] }),
        instancesFor: async ({ systemIds }) => instances(systemIds),
      },
      definePluginMetadata(testPluginMetadata({ pluginId: "healthcheck" })),
    );
    return registry;
  };
  const plainProviders = lookupOf(Object.values(sampleCatalog()));

  const trigger = (target: object, behavior?: string): AutomationDefinition =>
    ({
      triggers: [{ event: "healthcheck.system_becomes_unhealthy", target, behavior }],
      conditions: [],
      actions: [],
    }) as unknown as AutomationDefinition;

  it("warns about a target that matches no systems", async () => {
    const warnings = await collectTargetWarnings({
      definition: trigger({ environments: ["e_prod"], exclude: { systems: ["s1", "s3", "s4", "s5"] } }),
      providers: plainProviders,
      outcomes: registryWith((ids) => [...ids]),
      reader: fakeReader,
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.path).toEqual(["triggers", 0, "target"]);
    expect(warnings[0]!.message).toContain("matches no systems");
  });

  it("warns when first / all resolves to more instances than the runtime evaluates", async () => {
    const warnings = await collectTargetWarnings({
      definition: trigger({ groups: ["g_pay"] }, "first"),
      providers: plainProviders,
      outcomes: registryWith(() => Array.from({ length: 501 }, (_, i) => `i${i}`)),
      reader: fakeReader,
    });
    expect(warnings.map((w) => w.message)).toEqual([
      expect.stringContaining("501 items"),
    ]);
  });

  it("warns about behavior all over a large group, not over each", async () => {
    const many = () => Array.from({ length: 30 }, (_, i) => `i${i}`);
    const all = await collectTargetWarnings({
      definition: trigger({ groups: ["g_pay"] }, "all"),
      providers: plainProviders,
      outcomes: registryWith(many),
      reader: fakeReader,
    });
    expect(all).toHaveLength(1);
    expect(all[0]!.path).toEqual(["triggers", 0, "behavior"]);
    const each = await collectTargetWarnings({
      definition: trigger({ groups: ["g_pay"] }, "each"),
      providers: plainProviders,
      outcomes: registryWith(many),
      reader: fakeReader,
    });
    expect(each).toEqual([]);
  });

  it("gives no warning for a healthy, small target", async () => {
    expect(
      await collectTargetWarnings({
        definition: trigger({ groups: ["g_pay"] }, "all"),
        providers: plainProviders,
        outcomes: registryWith((ids) => [...ids]),
        reader: fakeReader,
      }),
    ).toEqual([]);
  });
});
