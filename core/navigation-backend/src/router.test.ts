import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RealUser, type ResourceResolver } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { defineAccessRule } from "@checkstack/common";
import {
  RECENT_LIMIT,
  STARRED_LIMIT,
  navTargetKey,
  type NavTarget,
} from "@checkstack/navigation-common";
import { createNavigationRouter } from "./router";
import { createInMemoryNavigationStore } from "./testing/in-memory-store";
import { createFindabilityService } from "./findability/service";
import {
  createInMemoryFindabilitySettings,
  createInMemoryFindabilityStore,
} from "./testing/in-memory-findability";

const userA: RealUser = { type: "user", id: "user-a" };
const userB: RealUser = { type: "user", id: "user-b" };
const as = (user: RealUser) => ({ context: createMockRpcContext({ user }) });

const page = (routeId: string): NavTarget => ({ kind: "page", routeId });
const system = (id: string): NavTarget => ({
  kind: "resource",
  resourceType: "catalog.system",
  resourceId: id,
});

function setup({
  names,
}: { names?: Map<string, string> } = {}) {
  let tick = 0;
  const memory = createInMemoryNavigationStore({
    // Strictly increasing clock so "most recent" is deterministic.
    now: () => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000),
  });
  const systemResolver: ResourceResolver = {
    readAccess: defineAccessRule(
      { pluginId: "catalog" },
      { label: "System", labelPlural: "Systems", resource: "system", level: "read", description: "Read systems" },
    ),
    resolve: async ({ ids }) =>
      new Map(
        ids.flatMap((id) => {
          const name = names?.get(id);
          return name === undefined ? [] : [[id, { id, name }] as const];
        }),
      ),
    search: async () => ({ items: [] }),
  };
  const router = createNavigationRouter({
    store: memory.store,
    findability: createFindabilityService({
      store: createInMemoryFindabilityStore().store,
      settings: createInMemoryFindabilitySettings(),
    }),
    resourceResolvers: {
      get: (type) =>
        names && type === "catalog.system" ? systemResolver : undefined,
    },
    logger: { warn: () => {} },
  });
  return { router, memory };
}

describe("navigation router: per-user scoping", () => {
  it("user A never reads user B's starred, recent or preferences", async () => {
    const { router } = setup();
    await call(router.star, { target: page("b.only"), label: "B" }, as(userB));
    await call(router.recordVisit, { target: page("b.visit"), label: "BV" }, as(userB));
    await call(router.setPreferences, { defaultEnvironmentId: "env-b" }, as(userB));

    expect(await call(router.listStarred, undefined, as(userA))).toEqual([]);
    expect(await call(router.listRecent, undefined, as(userA))).toEqual([]);
    expect(await call(router.getPreferences, undefined, as(userA))).toEqual({
      defaultEnvironmentId: null,
    });
  });

  it("user A cannot unstar or reorder user B's items", async () => {
    const { router } = setup();
    const b1 = await call(router.star, { target: page("one"), label: "1" }, as(userB));
    const b2 = await call(router.star, { target: page("two"), label: "2" }, as(userB));

    await call(router.unstar, { key: b1.key }, as(userA));
    await call(router.reorderStarred, { keys: [b2.key, b1.key] }, as(userA));

    const bList = await call(router.listStarred, undefined, as(userB));
    expect(bList.map((i) => [i.key, i.position])).toEqual([
      [b1.key, 0],
      [b2.key, 1],
    ]);
  });

  it("starring the same target as another user creates a separate row", async () => {
    const { router, memory } = setup();
    await call(router.star, { target: page("shared"), label: "Mine" }, as(userA));
    await call(router.star, { target: page("shared"), label: "Theirs" }, as(userB));
    expect(memory.rows.length).toBe(2);
    const aList = await call(router.listStarred, undefined, as(userA));
    expect(aList.map((i) => i.label)).toEqual(["Mine"]);
  });

  it("rejects unauthenticated callers", async () => {
    const { router } = setup();
    await expect(
      call(router.listStarred, undefined, {
        context: createMockRpcContext({ user: undefined }),
      }),
    ).rejects.toThrow();
  });
});

describe("navigation router: starring", () => {
  it("is idempotent: starring again updates the label and keeps the position", async () => {
    const { router } = setup();
    await call(router.star, { target: page("a"), label: "A" }, as(userA));
    await call(router.star, { target: page("b"), label: "B" }, as(userA));
    const again = await call(router.star, { target: page("a"), label: "A2" }, as(userA));

    expect(again.position).toBe(0);
    expect(again.label).toBe("A2");
    const list = await call(router.listStarred, undefined, as(userA));
    expect(list.map((i) => i.label)).toEqual(["A2", "B"]);
  });

  it("keys targets by navTargetKey", async () => {
    const { router } = setup();
    const item = await call(router.star, { target: system("s1"), label: "S" }, as(userA));
    expect(item.key).toBe(navTargetKey({ target: system("s1") }));
    expect(item.kind).toBe("star");
  });

  it(`rejects a new star once ${STARRED_LIMIT} items are starred`, async () => {
    const { router } = setup();
    for (let i = 0; i < STARRED_LIMIT; i++) {
      await call(router.star, { target: page(`p${i}`), label: `P${i}` }, as(userA));
    }
    await expect(
      call(router.star, { target: page("one-too-many"), label: "X" }, as(userA)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // Re-starring an existing item is still allowed at the cap.
    const again = await call(router.star, { target: page("p0"), label: "Again" }, as(userA));
    expect(again.label).toBe("Again");
    // Another user's cap is independent.
    await call(router.star, { target: page("b"), label: "B" }, as(userB));
  });

  it("unstar removes the item and is a no-op when absent", async () => {
    const { router } = setup();
    const a = await call(router.star, { target: page("a"), label: "A" }, as(userA));
    await call(router.unstar, { key: a.key }, as(userA));
    await call(router.unstar, { key: a.key }, as(userA));
    expect(await call(router.listStarred, undefined, as(userA))).toEqual([]);
  });

  it("reorder applies the given order and ignores unknown keys", async () => {
    const { router } = setup();
    const a = await call(router.star, { target: page("a"), label: "A" }, as(userA));
    const b = await call(router.star, { target: page("b"), label: "B" }, as(userA));
    const c = await call(router.star, { target: page("c"), label: "C" }, as(userA));
    await call(
      router.reorderStarred,
      { keys: ["p:unknown", c.key, a.key, b.key] },
      as(userA),
    );
    const list = await call(router.listStarred, undefined, as(userA));
    expect(list.map((i) => i.key)).toEqual([c.key, a.key, b.key]);
  });
});

describe("navigation router: recent", () => {
  it(`keeps only the ${RECENT_LIMIT} most recent visits, newest first`, async () => {
    const { router, memory } = setup();
    for (let i = 0; i < RECENT_LIMIT + 5; i++) {
      await call(router.recordVisit, { target: page(`p${i}`), label: `P${i}` }, as(userA));
    }
    const recent = await call(router.listRecent, undefined, as(userA));
    expect(recent.length).toBe(RECENT_LIMIT);
    expect(recent[0].label).toBe(`P${RECENT_LIMIT + 4}`);
    expect(recent.at(-1)?.label).toBe("P5");
    // Pruned in storage, not just hidden.
    expect(memory.rows.filter((r) => r.kind === "recent").length).toBe(RECENT_LIMIT);
  });

  it("revisiting moves an item to the top without duplicating it", async () => {
    const { router } = setup();
    await call(router.recordVisit, { target: page("a"), label: "A" }, as(userA));
    await call(router.recordVisit, { target: page("b"), label: "B" }, as(userA));
    await call(router.recordVisit, { target: page("a"), label: "A again" }, as(userA));
    const recent = await call(router.listRecent, undefined, as(userA));
    expect(recent.map((i) => i.label)).toEqual(["A again", "B"]);
  });

  it("one user's visits never prune another user's recent list", async () => {
    const { router } = setup();
    await call(router.recordVisit, { target: page("b"), label: "B" }, as(userB));
    for (let i = 0; i < RECENT_LIMIT + 1; i++) {
      await call(router.recordVisit, { target: page(`p${i}`), label: `P${i}` }, as(userA));
    }
    const bRecent = await call(router.listRecent, undefined, as(userB));
    expect(bRecent.map((i) => i.label)).toEqual(["B"]);
  });
});

describe("navigation router: resource labels", () => {
  it("refreshes resource labels and omits deleted resources without deleting rows", async () => {
    const { router, memory } = setup({
      names: new Map([["s1", "Checkout API (renamed)"]]),
    });
    await call(router.star, { target: system("s1"), label: "Checkout API" }, as(userA));
    await call(router.star, { target: system("deleted"), label: "Old" }, as(userA));
    await call(router.star, { target: page("home"), label: "Home" }, as(userA));

    const list = await call(router.listStarred, undefined, as(userA));
    expect(list.map((i) => i.label)).toEqual(["Checkout API (renamed)", "Home"]);
    expect(memory.rows.length).toBe(3);
  });

  it("hides resource types without a resolver (access cannot be checked)", async () => {
    const { router } = setup();
    await call(router.recordVisit, { target: system("s1"), label: "Stored" }, as(userA));
    await call(router.recordVisit, { target: page("home"), label: "Home" }, as(userA));
    const recent = await call(router.listRecent, undefined, as(userA));
    expect(recent.map((i) => i.label)).toEqual(["Home"]);
  });

  it("never shows a resource the user can no longer read", async () => {
    const { router } = setup({
      names: new Map([
        ["s1", "Checkout API"],
        ["secret", "Secret system"],
      ]),
    });
    await call(router.star, { target: system("s1"), label: "Checkout API" }, as(userA));
    await call(router.star, { target: system("secret"), label: "Secret system" }, as(userA));
    await call(router.recordVisit, { target: system("secret"), label: "Secret system" }, as(userA));

    const context = createMockRpcContext({ user: userA });
    (context.auth.listAccessibleObjectIds as unknown as ReturnType<typeof mock>).mockImplementation(
      async (params: { objectIds: string[] }) =>
        params.objectIds.filter((id) => id !== "secret"),
    );
    const starred = await call(router.listStarred, undefined, { context });
    const recent = await call(router.listRecent, undefined, { context });
    expect(starred.map((i) => i.label)).toEqual(["Checkout API"]);
    expect(recent).toEqual([]);
  });

  it("asks the auth service for READ on the resolver's rule, honoring a global grant", async () => {
    const { router } = setup({ names: new Map([["s1", "Checkout API"]]) });
    await call(router.star, { target: system("s1"), label: "x" }, as(userA));
    const withRule: RealUser = { ...userA, accessRules: ["catalog.system.read"] };
    const context = createMockRpcContext({ user: withRule });
    await call(router.listStarred, undefined, { context });
    expect(context.auth.listAccessibleObjectIds).toHaveBeenCalledWith({
      userId: "user-a",
      userType: "user",
      objectType: "catalog.system",
      objectIds: ["s1"],
      action: "read",
      hasGlobalAccess: true,
    });
  });

  it("skips rows with a malformed stored target", async () => {
    const { router, memory } = setup();
    await call(router.star, { target: page("ok"), label: "OK" }, as(userA));
    memory.rows.push({
      userId: userA.id,
      kind: "star",
      key: "broken",
      target: { kind: "nope" },
      label: "Broken",
      position: 5,
      visitedAt: new Date(),
      createdAt: new Date(),
    });
    const list = await call(router.listStarred, undefined, as(userA));
    expect(list.map((i) => i.label)).toEqual(["OK"]);
  });
});

describe("navigation router: preferences", () => {
  it("defaults to a null environment", async () => {
    const { router } = setup();
    expect(await call(router.getPreferences, undefined, as(userA))).toEqual({
      defaultEnvironmentId: null,
    });
  });

  it("sets, keeps on an empty update, and clears", async () => {
    const { router } = setup();
    expect(
      await call(router.setPreferences, { defaultEnvironmentId: "env-1" }, as(userA)),
    ).toEqual({ defaultEnvironmentId: "env-1" });
    expect(await call(router.setPreferences, {}, as(userA))).toEqual({
      defaultEnvironmentId: "env-1",
    });
    expect(
      await call(router.setPreferences, { defaultEnvironmentId: null }, as(userA)),
    ).toEqual({ defaultEnvironmentId: null });
  });
});

describe("in-memory store deleteUser (mirrors the userDeleted hook)", () => {
  it("removes only that user's rows and preferences", async () => {
    const { router, memory } = setup();
    await call(router.star, { target: page("a"), label: "A" }, as(userA));
    await call(router.star, { target: page("b"), label: "B" }, as(userB));
    await call(router.setPreferences, { defaultEnvironmentId: "e" }, as(userA));
    await memory.store.deleteUser({ userId: userA.id });
    expect(memory.rows.map((r) => r.userId)).toEqual([userB.id]);
    expect(memory.preferences.has(userA.id)).toBe(false);
  });
});
