import { describe, expect, test } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { catalogAccess } from "@checkstack/catalog-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import { filterReadablePages, listReadablePages } from "./page-access";

const pages = [
  { id: "p1", systemId: "s1" },
  { id: "p2", systemId: "s2" },
  { id: "p3", systemId: "s3" },
];

/** Team grants: the user reaches only s2. */
const resolver: SystemAccessResolver = {
  accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) =>
    hasGlobalAccess ? systemIds : systemIds.filter((id) => id === "s2"),
};

const globalHolder: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: [catalogAccess.system.read.qualifiedId],
  roles: [],
  teamIds: [],
} as AuthUser;
const teamGrantHolder: AuthUser = {
  type: "user",
  id: "u2",
  accessRules: [],
  roles: [],
  teamIds: ["t"],
} as AuthUser;
const nobody: AuthUser = {
  type: "user",
  id: "u3",
  accessRules: [],
  roles: [],
  teamIds: [],
} as AuthUser;
const service = { type: "service", pluginId: "automation" } as AuthUser;
const guest = {
  type: "user",
  id: "anonymous",
  accessRules: [],
  roles: [],
  teamIds: [],
} as AuthUser;

describe("filterReadablePages: pages are visible only for readable systems", () => {
  test("a holder of the global system read rule sees every page", async () => {
    expect(
      await filterReadablePages({ principal: globalHolder, pages, resolver }),
    ).toEqual(pages);
  });
  test("a page of a team-private system stays hidden from a global holder", async () => {
    // Auth answers a global holder with everything but private objects.
    const withPrivate: SystemAccessResolver = {
      accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) =>
        hasGlobalAccess ? systemIds.filter((id) => id !== "s2") : [],
    };
    expect(
      await filterReadablePages({
        principal: globalHolder,
        pages,
        resolver: withPrivate,
      }),
    ).toEqual(pages.filter((page) => page.systemId !== "s2"));
  });
  test("a team-grant holder sees only pages of systems they can read", async () => {
    expect(
      await filterReadablePages({
        principal: teamGrantHolder,
        pages,
        resolver,
      }),
    ).toEqual([pages[1]!]);
  });
  test("a caller with neither sees nothing", async () => {
    const none: SystemAccessResolver = { accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) => (hasGlobalAccess ? systemIds : []) };
    expect(
      await filterReadablePages({ principal: nobody, pages, resolver: none }),
    ).toEqual([]);
  });
  test("a service sees every page", async () => {
    expect(
      await filterReadablePages({ principal: service, pages, resolver }),
    ).toEqual(pages);
  });
  test("the anonymous guest never sees a page", async () => {
    expect(
      await filterReadablePages({ principal: guest, pages, resolver }),
    ).toEqual([]);
  });
  test("no pages: no resolver call", async () => {
    let called = false;
    const spy: SystemAccessResolver = {
      accessibleSystemIds: async () => {
        called = true;
        return [];
      },
    };
    expect(
      await filterReadablePages({
        principal: nobody,
        pages: [],
        resolver: spy,
      }),
    ).toEqual([]);
    expect(called).toBe(false);
  });
});

describe("listReadablePages: a full page of readable alerts", () => {
  // Newest first; far more alerts of systems the team cannot read than asked for.
  const all = [
    ...Array.from({ length: 1000 }, (_, i) => ({
      id: `other-${i}`,
      systemId: "s1",
    })),
    { id: "mine-1", systemId: "s2" },
    { id: "mine-2", systemId: "s2" },
  ];
  const store = {
    pageSystemIds: async () => [...new Set(all.map((page) => page.systemId))],
    listPages: async ({
      systemIds,
      limit,
    }: {
      systemIds?: string[];
      limit: number;
    }) =>
      all
        .filter((page) => !systemIds || systemIds.includes(page.systemId))
        .slice(0, limit),
  };
  const idsFor = async (principal: AuthUser) =>
    (
      await listReadablePages({
        principal,
        filter: "history",
        limit: 2,
        store,
        resolver,
      })
    ).map((page) => page.id);

  test("a team-grant holder gets their older alerts", async () => {
    expect(await idsFor(teamGrantHolder)).toEqual(["mine-1", "mine-2"]);
  });
  test("a global holder and a service get the newest", async () => {
    expect(await idsFor(globalHolder)).toEqual(["other-0", "other-1"]);
    expect(await idsFor(service)).toEqual(["other-0", "other-1"]);
  });
  test("a caller without any grant gets nothing", async () => {
    const none: SystemAccessResolver = { accessibleSystemIds: async () => [] };
    expect(
      await listReadablePages({
        principal: nobody,
        filter: "all",
        limit: 10,
        store,
        resolver: none,
      }),
    ).toEqual([]);
  });
});
