import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import type { TriageAckStore } from "./ack-store";
import { createTriageRegistry } from "./registry";
import { createTriageService } from "./service";
import { createGuestPrincipal, type SystemAccessResolver } from "@checkstack/triage-backend-api";
import type { TriageCoverageGap } from "@checkstack/triage-backend-api";

/**
 * Behavioral pin of the handler-enforced gate of `getScopeSystemIds` and
 * `getCoverageGaps` (the contract carries an `accessNote`, no mode): a holder
 * of the issues rule globally, a team-grant holder and a caller with neither
 * each get exactly the systems they may see problems for, and every coverage
 * contributor is only ever handed that set.
 */
import { resolution, testScope } from "./kinds.test-utils";
const meta = testPluginMetadata({ pluginId: "test" });
const ALL = ["s1", "s2", "s3", "s4"];

const globalHolder: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: ["triage.issues.read"],
  teamIds: ["t-admin"],
};
const teamMember: AuthUser = { type: "user", id: "member", accessRules: [], teamIds: ["t1"] };
const neither: AuthUser = { type: "user", id: "nobody", accessRules: [] };
const service$: AuthUser = { type: "service", pluginId: "ai" };

function setup({
  gaps = [] as TriageCoverageGap[],
  directoryExtras = {},
}: { gaps?: TriageCoverageGap[]; directoryExtras?: Record<string, unknown> } = {}) {
  const registry = createTriageRegistry();
  // The team grants of the team member: s1 and s2 (a global catalog read rule
  // would show more; a team member only reads through grants).
  const grants = ["s1", "s2"];
  const resolver: SystemAccessResolver = {
    accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) => hasGlobalAccess ? systemIds : systemIds.filter((id) => grants.includes(id)),
  };
  registry.setDirectory({ directory: {
      systemsListHref: "/systems",
      describeSystems: async ({ systemIds }) =>
        systemIds.map((id) => ({ id, name: id, href: null, ownerTeam: null })),
      // The catalog's own read check: a global holder reads all, a team member
      // reads the granted ones, a caller with nothing reads nothing.
      listReadableSystemIds: async ({ principal }) => {
        if (principal.type === "service") return ALL;
        if (principal.type !== "user") return null;
        if (principal.id === "admin") return ALL;
        if (principal.id === "member") return grants;
        return [];
      },
      listSystemIdsInEnvironment: async ({ environmentId }) =>
        environmentId === "prod" ? ["s1", "s3"] : [],
      ...directoryExtras,
    }, owner: meta });
  registry.addScope({ provider: testScope({
      scope: "test.teams",
      defaultCandidate: true,
      resolveSystemIds: async ({ principal }) =>
        resolution(principal.type === "user" && principal.teamIds?.length ? ["s1", "s3"] : null),
    }), owner: meta });
  registry.addScope({ provider: testScope({ scope: "test.starred", resolveSystemIds: async () => resolution(["s2", "s4"]) }), owner: meta });
  for (const gap of gaps) registry.addCoverageGap({ gap: gap, owner: meta });
  const warn = mock((_: string) => {});
  const service = createTriageService({
    registry,
    cache: { read: async ({ load }) => load(), evict: async () => {} },
    store: {} as TriageAckStore,
    resolver,
    emitChanged: () => {},
    logger: { warn },
  });
  return { service, registry, warn };
}

describe("getScopeSystemIds", () => {
  it("all: a global holder gets every readable system", async () => {
    const { service } = setup();
    const { systemIds } = await service.getScopeSystemIds({ principal: globalHolder, scope: "all" });
    expect(systemIds.toSorted()).toEqual(ALL);
  });

  it("all: a team-grant holder gets only the systems a grant covers", async () => {
    const { service } = setup();
    const { systemIds } = await service.getScopeSystemIds({ principal: teamMember, scope: "all" });
    expect(systemIds.toSorted()).toEqual(["s1", "s2"]);
  });

  it("all: a caller with neither the rule nor a grant gets nothing", async () => {
    const { service } = setup();
    expect(await service.getScopeSystemIds({ principal: neither, scope: "all" })).toEqual({ systemIds: [] });
  });

  it("an anonymous visitor gets nothing", async () => {
    const { service } = setup();
    const guest = createGuestPrincipal({ accessRules: ["triage.issues.read"] });
    expect(await service.getScopeSystemIds({ principal: guest, scope: "all" })).toEqual({ systemIds: [] });
  });

  it("a scope list is narrowed to what the caller may see, never widened", async () => {
    const { service } = setup();
    // teams = s1, s3; the team member has a grant on s1 only.
    expect(
      (await service.getScopeSystemIds({ principal: teamMember, scope: "test.teams" })).systemIds,
    ).toEqual(["s1"]);
    expect(
      (await service.getScopeSystemIds({ principal: globalHolder, scope: "test.teams" })).systemIds.toSorted(),
    ).toEqual(["s1", "s3"]);
    // starred = s2, s4: the team member reads s2 only.
    expect(
      (await service.getScopeSystemIds({ principal: teamMember, scope: "test.starred" })).systemIds,
    ).toEqual(["s2"]);
  });

  it("a requested scope that does not apply to the caller is empty, not All", async () => {
    const { service } = setup();
    expect(await service.getScopeSystemIds({ principal: neither, scope: "test.teams" })).toEqual({ systemIds: [] });
    expect(await service.getScopeSystemIds({ principal: service$, scope: "test.teams" })).toEqual({ systemIds: [] });
  });

  it("with no scope given, uses My teams when the caller has a team and All otherwise", async () => {
    const { service } = setup();
    expect((await service.getScopeSystemIds({ principal: globalHolder })).systemIds.toSorted()).toEqual([
      "s1",
      "s3",
    ]);
    expect((await service.getScopeSystemIds({ principal: service$ })).systemIds.toSorted()).toEqual(ALL);
  });

  it("narrows to the top-bar environment", async () => {
    const { service } = setup();
    expect(
      (await service.getScopeSystemIds({ principal: globalHolder, scope: "all", environmentId: "prod" }))
        .systemIds.toSorted(),
    ).toEqual(["s1", "s3"]);
    expect(
      (await service.getScopeSystemIds({ principal: teamMember, scope: "all", environmentId: "prod" })).systemIds,
    ).toEqual(["s1"]);
  });

  it("returns nothing without a system directory instead of everything", async () => {
    const registry = createTriageRegistry();
    const service = createTriageService({
      registry,
      cache: { read: async ({ load }) => load(), evict: async () => {} },
      store: {} as TriageAckStore,
      resolver: { accessibleSystemIds: async ({ systemIds }) => systemIds },
      emitChanged: () => {},
      logger: { warn: () => {} },
    });
    expect(await service.getScopeSystemIds({ principal: globalHolder, scope: "all" })).toEqual({ systemIds: [] });
  });
});

describe("getCoverageGaps", () => {
  /** A gap whose affected systems are the first `count` systems it is handed. */
  const gap = ({
    id,
    count,
    order,
    calls,
  }: {
    id: string;
    count: number;
    order?: number;
    calls?: Array<{ id: string; systemIds: string[] }>;
  }): TriageCoverageGap => ({
    id,
    label: `without ${id}`,
    ...(order === undefined ? {} : { order }),
    describe: async ({ systemIds }) => {
      calls?.push({ id, systemIds });
      return { systemIds: Array.from({ length: count }, (_, i) => `x${i}`) };
    },
  });

  it("calls every contributor once with exactly the caller's scope systems", async () => {
    const calls: Array<{ id: string; systemIds: string[] }> = [];
    const { service } = setup({
      gaps: [gap({ id: "test.a", count: 2, calls }), gap({ id: "test.b", count: 1, calls })],
    });
    await service.getCoverageGaps({ principal: teamMember, scope: "all" });
    expect(calls.map((c) => c.id).toSorted()).toEqual(["test.a", "test.b"]);
    for (const call of calls) expect(call.systemIds.toSorted()).toEqual(["s1", "s2"]);

    calls.length = 0;
    await service.getCoverageGaps({ principal: globalHolder, scope: "all" });
    for (const call of calls) expect(call.systemIds.toSorted()).toEqual(ALL);
  });

  it("never calls a contributor for a caller who sees no system", async () => {
    const calls: Array<{ id: string; systemIds: string[] }> = [];
    const { service } = setup({ gaps: [gap({ id: "test.a", count: 5, calls })] });
    expect(await service.getCoverageGaps({ principal: neither, scope: "all" })).toEqual({
      items: [],
      partial: false,
    });
    expect(calls).toEqual([]);
  });

  it("omits zero counts and orders by order then id", async () => {
    const { service } = setup({
      gaps: [
        gap({ id: "test.zeta", count: 4, order: 10 }),
        gap({ id: "test.none", count: 0, order: 1 }),
        gap({ id: "test.beta", count: 2 }),
        gap({ id: "test.alpha", count: 3 }),
      ],
    });
    const result = await service.getCoverageGaps({ principal: globalHolder, scope: "all" });
    expect(result.items.map((i) => [i.id, i.count, i.label, i.href])).toEqual([
      ["test.zeta", 4, "without test.zeta", "/systems?coverage=test.zeta&scope=all"],
      ["test.alpha", 3, "without test.alpha", "/systems?coverage=test.alpha&scope=all"],
      ["test.beta", 2, "without test.beta", "/systems?coverage=test.beta&scope=all"],
    ]);
    expect(result.partial).toBe(false);
  });

  it("is independent of registration order", async () => {
    const gaps = [gap({ id: "test.a", count: 1 }), gap({ id: "test.b", count: 2 }), gap({ id: "test.c", count: 3, order: 5 })];
    const forward = await setup({ gaps }).service.getCoverageGaps({ principal: globalHolder, scope: "all" });
    const backward = await setup({ gaps: gaps.toReversed() }).service.getCoverageGaps({
      principal: globalHolder,
      scope: "all",
    });
    expect(backward).toEqual(forward);
    expect(forward.items.map((i) => i.id)).toEqual(["test.c", "test.a", "test.b"]);
  });

  it("isolates a failing contributor: the others are returned and the result is partial", async () => {
    const { service, warn } = setup({
      gaps: [
        gap({ id: "test.ok", count: 2 }),
        {
          id: "test.broken",
          label: "without broken",
          describe: async () => {
            throw new Error("db down");
          },
        },
      ],
    });
    const result = await service.getCoverageGaps({ principal: globalHolder, scope: "all" });
    expect(result.items.map((i) => i.id)).toEqual(["test.ok"]);
    expect(result.partial).toBe(true);
    expect(warn.mock.calls.some(([message]) => message.includes("broken") && message.includes("db down"))).toBe(
      true,
    );
  });

  it("rejects a second contribution with the same id", () => {
    const { registry } = setup({ gaps: [gap({ id: "test.a", count: 1 })] });
    expect(() => registry.addCoverageGap({ gap: gap({ id: "test.a", count: 1 }), owner: meta })).toThrow(/Duplicate triage\.coverageGap "test.a"/);
  });
});

describe("getCoverageGapSystems", () => {
  /** A gap that marks every system but s3 as affected, recording what it was handed. */
  const gapFor = (calls: string[][] = []): TriageCoverageGap => ({
    id: "test.no-x",
    label: "without x",
    describe: async ({ systemIds }) => {
      calls.push(systemIds);
      return { systemIds: systemIds.filter((id) => id !== "s3") };
    },
  });

  it("a global holder gets the affected systems of every readable system", async () => {
    const { service } = setup({ gaps: [gapFor()] });
    const result = await service.getCoverageGapSystems({ principal: globalHolder, gapId: "test.no-x", scope: "all" });
    expect(result?.systemIds.toSorted()).toEqual(["s1", "s2", "s4"]);
  });

  it("a team-grant holder is handed, and so gets, only the systems a grant covers", async () => {
    const calls: string[][] = [];
    const { service } = setup({ gaps: [gapFor(calls)] });
    const result = await service.getCoverageGapSystems({ principal: teamMember, gapId: "test.no-x", scope: "all" });
    expect(result?.systemIds.toSorted()).toEqual(["s1", "s2"]);
    expect(calls.map((ids) => ids.toSorted())).toEqual([["s1", "s2"]]);
  });

  it("a caller with neither the rule nor a grant gets an empty list and no contributor call", async () => {
    const calls: string[][] = [];
    const { service } = setup({ gaps: [gapFor(calls)] });
    expect(await service.getCoverageGapSystems({ principal: neither, gapId: "test.no-x", scope: "all" })).toEqual({
      systemIds: [],
    });
    expect(calls).toEqual([]);
  });

  it("an anonymous visitor gets nothing", async () => {
    const calls: string[][] = [];
    const { service } = setup({ gaps: [gapFor(calls)] });
    const guest = createGuestPrincipal({ accessRules: ["triage.issues.read"] });
    expect(await service.getCoverageGapSystems({ principal: guest, gapId: "test.no-x", scope: "all" })).toEqual({
      systemIds: [],
    });
    expect(calls).toEqual([]);
  });

  it("a service caller reads every system", async () => {
    const { service } = setup({ gaps: [gapFor()] });
    const result = await service.getCoverageGapSystems({ principal: service$, gapId: "test.no-x", scope: "all" });
    expect(result?.systemIds.toSorted()).toEqual(["s1", "s2", "s4"]);
  });

  it("is narrowed by scope and environment exactly like the count", async () => {
    const { service } = setup({ gaps: [gapFor()] });
    expect(
      (await service.getCoverageGapSystems({ principal: globalHolder, gapId: "test.no-x", scope: "test.teams" }))?.systemIds,
    ).toEqual(["s1"]);
    expect(
      (
        await service.getCoverageGapSystems({
          principal: globalHolder,
          gapId: "test.no-x",
          scope: "all",
          environmentId: "prod",
        })
      )?.systemIds,
    ).toEqual(["s1"]);
  });

  it("agrees with the count getCoverageGaps shows for the same scope", async () => {
    const { service } = setup({ gaps: [gapFor()] });
    for (const principal of [globalHolder, teamMember]) {
      const list = await service.getCoverageGapSystems({ principal, gapId: "test.no-x", scope: "all" });
      const counted = await service.getCoverageGaps({ principal, scope: "all" });
      expect(counted.items.map((item) => item.count)).toEqual([list?.systemIds.length ?? -1]);
    }
  });

  it("returns null for a gap id nobody registered", async () => {
    const { service } = setup({ gaps: [gapFor()] });
    expect(await service.getCoverageGapSystems({ principal: globalHolder, gapId: "test.nope", scope: "all" })).toBeNull();
  });

  it("surfaces a failing contributor instead of an empty list", async () => {
    const { service } = setup({
      gaps: [
        {
          id: "test.no-x",
          label: "without x",
          describe: async () => {
            throw new Error("db down");
          },
        },
      ],
    });
    await expect(
      service.getCoverageGapSystems({ principal: globalHolder, gapId: "test.no-x", scope: "all" }),
    ).rejects.toThrow("db down");
  });
});
