import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { navTargetKey, type NavTarget } from "@checkstack/navigation-common";
import { createInMemoryNavigationStore } from "./testing/in-memory-store";
import {
  createStarredTriageScope,
  starredSystemIds,
  STARRED_SYSTEM_RESOURCE_TYPE,
} from "./triage-scope";

const system = (id: string): NavTarget => ({
  kind: "resource",
  resourceType: STARRED_SYSTEM_RESOURCE_TYPE,
  resourceId: id,
});

const star = async ({
  store,
  userId,
  target,
}: {
  store: ReturnType<typeof createInMemoryNavigationStore>["store"];
  userId: string;
  target: NavTarget;
}) => {
  await store.star({
    userId,
    key: navTargetKey({ target }),
    target,
    label: "x",
    limit: 100,
  });
};

describe("starredSystemIds", () => {
  it("keeps only catalog system resources, in star order, without duplicates", () => {
    const rows = [
      { target: system("s2"), position: 1 },
      { target: { kind: "page", routeId: "catalog.config" }, position: 0 },
      {
        target: {
          kind: "resource",
          resourceType: "dashboards.dashboard",
          resourceId: "d1",
        },
        position: 2,
      },
      { target: system("s1"), position: 0 },
      { target: system("s1"), position: 5 },
      { target: { garbage: true }, position: 3 },
    ];
    expect(starredSystemIds({ rows })).toEqual(["s1", "s2"]);
  });

  it("returns an empty list when nothing is starred", () => {
    expect(starredSystemIds({ rows: [] })).toEqual([]);
  });
});

describe("starred triage scope", () => {
  it("resolves the user's own starred systems only", async () => {
    const { store } = createInMemoryNavigationStore();
    await star({ store, userId: "a", target: system("s1") });
    await star({ store, userId: "a", target: { kind: "page", routeId: "x" } });
    await star({ store, userId: "b", target: system("s2") });

    const scope = createStarredTriageScope({ store });
    expect(scope.scope).toBe("navigation.starred");
    expect(scope.aliases).toEqual(["starred"]);
    expect(
      await scope.resolveSystemIds({ principal: { type: "user", id: "a" } }),
    ).toEqual({ kind: "systems", systemIds: ["s1"] });
    expect(
      await scope.resolveSystemIds({ principal: { type: "user", id: "b" } }),
    ).toEqual({ kind: "systems", systemIds: ["s2"] });
  });

  it("gives a user without stars an empty (not missing) scope", async () => {
    const scope = createStarredTriageScope({
      store: createInMemoryNavigationStore().store,
    });
    expect(
      await scope.resolveSystemIds({ principal: { type: "user", id: "a" } }),
    ).toEqual({ kind: "systems", systemIds: [] });
  });

  it("does not apply to services and applications", async () => {
    const scope = createStarredTriageScope({
      store: createInMemoryNavigationStore().store,
    });
    for (const principal of [
      { type: "service", pluginId: "x" },
      { type: "application", id: "app" },
    ] as AuthUser[]) {
      expect(await scope.resolveSystemIds({ principal })).toEqual({
        kind: "unavailable",
      });
    }
  });
});
