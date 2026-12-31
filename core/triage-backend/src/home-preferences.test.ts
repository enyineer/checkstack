import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type RealUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  planHomeVisit,
  resolveStoredHomePreferences,
  type SetHomePreferencesInput,
} from "@checkstack/triage-common";
import {
  buildHomePreferencesChanges,
  type HomePreferencesStore,
} from "./home-preferences-store";
import { createTriageRouter } from "./router";

/** In-memory store keyed by user id, with the real store's rules. */
const createFakeStore = () => {
  interface Row {
    scope: string | null;
    hiddenSections: string[];
    lastVisitAt: Date | null;
  }
  const rows = new Map<string, Row>();
  const store: HomePreferencesStore = {
    async get({ userId }) {
      return resolveStoredHomePreferences({ ...rows.get(userId) });
    },
    async update({ userId, changes, now = new Date() }) {
      const changed = buildHomePreferencesChanges({ changes, now });
      const previous = rows.get(userId) ?? {
        scope: null,
        hiddenSections: [],
        lastVisitAt: null,
      };
      const next: Row = {
        scope: changed.scope ?? previous.scope,
        hiddenSections: changed.hiddenSections ?? previous.hiddenSections,
        lastVisitAt: previous.lastVisitAt,
      };
      rows.set(userId, next);
      return resolveStoredHomePreferences({ ...next });
    },
    async recordVisit({ userId, now = new Date() }) {
      const previous = rows.get(userId) ?? {
        scope: null,
        hiddenSections: [],
        lastVisitAt: null,
      };
      const { previousVisitAt, nextVisitAt } = planHomeVisit({
        stored: previous.lastVisitAt?.toISOString() ?? null,
        now,
      });
      if (nextVisitAt !== null) {
        rows.set(userId, { ...previous, lastVisitAt: new Date(nextVisitAt) });
      }
      return { previousVisitAt };
    },
    async deleteForUser({ userId }) {
      rows.delete(userId);
    },
  };
  return { store, rows };
};

const user = (id: string): RealUser => ({
  type: "user",
  id,
  accessRules: [],
  roles: [],
});

const setup = () => {
  const { store, rows } = createFakeStore();
  // Only the home-preferences handlers run: the other collaborators are unused.
  const unused = {} as never;
  const router = createTriageRouter({
    service: unused,
    wallLinks: unused,
    probes: unused,
    resolveCreatorView: unused,
    homePreferences: store,
  });
  const contextFor = (id: string) => createMockRpcContext({ user: user(id) });
  return { router, rows, contextFor };
};

describe("buildHomePreferencesChanges", () => {
  const now = new Date("2026-01-01T00:00:00Z");

  it("writes the scope and the touched timestamp", () => {
    const changes: SetHomePreferencesInput = { scope: "test.teams" };
    expect(buildHomePreferencesChanges({ changes, now })).toEqual({
      scope: "test.teams",
      updatedAt: now,
    });
  });

  it("writes only what is given and de-duplicates hidden sections", () => {
    expect(
      buildHomePreferencesChanges({
        changes: { hiddenSections: ["a", "a", "b"] },
        now,
      }),
    ).toEqual({ hiddenSections: ["a", "b"], updatedAt: now });
  });
});

describe("triage router: home preferences", () => {
  it("returns nothing saved for a user without a row", async () => {
    const { router, contextFor } = setup();
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("alice"),
      }),
    ).toEqual({ scope: null, hiddenSections: [], lastVisitAt: null, saved: false });
  });

  it("stores and reads back the user's own preferences", async () => {
    const { router, contextFor } = setup();
    const written = await call(
      router.setHomePreferences,
      { scope: "test.teams" },
      { context: contextFor("alice") },
    );
    expect(written).toEqual({ scope: "test.teams", hiddenSections: [], lastVisitAt: null, saved: true });
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("alice"),
      }),
    ).toEqual({ scope: "test.teams", hiddenSections: [], lastVisitAt: null, saved: true });
  });

  it("a later update replaces the scope", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await call(router.setHomePreferences, { scope: "all" }, { context });
    expect(
      await call(router.setHomePreferences, { scope: "test.starred" }, { context }),
    ).toEqual({ scope: "test.starred", hiddenSections: [], lastVisitAt: null, saved: true });
  });

  it("never reads or writes another user's row", async () => {
    const { router, rows, contextFor } = setup();
    await call(
      router.setHomePreferences,
      { scope: "all" },
      { context: contextFor("alice") },
    );

    // Bob sees nothing of Alice's choice.
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("bob"),
      }),
    ).toEqual({ scope: null, hiddenSections: [], lastVisitAt: null, saved: false });

    // Bob's write lands on Bob's row only.
    await call(
      router.setHomePreferences,
      { scope: "test.starred" },
      { context: contextFor("bob") },
    );
    expect(rows.get("alice")?.scope).toBe("all");
    expect(rows.get("bob")?.scope).toBe("test.starred");
  });

  it("rejects a caller that is not a signed-in user", async () => {
    const { router } = setup();
    const service = createMockRpcContext({
      user: { type: "service", pluginId: "other" },
    });
    await expect(
      call(router.getHomePreferences, undefined, { context: service }),
    ).rejects.toThrow();
    await expect(
      call(router.setHomePreferences, { scope: "all" }, { context: service }),
    ).rejects.toThrow();
  });

  it("rejects an empty, invalid or view update (Home has no saved view)", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await expect(
      call(router.setHomePreferences, {} as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(
        router.setHomePreferences,
        { scope: "" } as never,
        { context },
      ),
    ).rejects.toThrow();
    await expect(
      call(router.setHomePreferences, { view: "dashboard" } as never, {
        context,
      }),
    ).rejects.toThrow();
  });

  it("saves hidden sections without touching the scope, and the reverse", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await call(router.setHomePreferences, { scope: "test.teams" }, { context });
    const hidden = await call(
      router.setHomePreferences,
      { hiddenSections: ["reliability"] },
      { context },
    );
    expect(hidden).toMatchObject({ scope: "test.teams", hiddenSections: ["reliability"] });
    const rescoped = await call(router.setHomePreferences, { scope: "all" }, { context });
    expect(rescoped).toMatchObject({ scope: "all", hiddenSections: ["reliability"] });
  });
});

describe("triage router: recordHomeVisit", () => {
  const at = (iso: string) => ({ now: () => new Date(iso) });

  const setupAt = (iso: string, shared?: ReturnType<typeof createFakeStore>) => {
    const { store, rows } = shared ?? createFakeStore();
    const unused = {} as never;
    const router = createTriageRouter({
      service: unused,
      wallLinks: unused,
      probes: unused,
      resolveCreatorView: unused,
      homePreferences: store,
      ...at(iso),
    });
    return { router, rows, store };
  };

  it("returns no previous visit the first time and stamps now", async () => {
    const first = setupAt("2026-12-08T10:00:00.000Z");
    const context = createMockRpcContext({ user: user("alice") });
    expect(await call(first.router.recordHomeVisit, undefined, { context })).toEqual({
      previousVisitAt: null,
    });
    expect(
      await call(first.router.getHomePreferences, undefined, { context }),
    ).toMatchObject({ lastVisitAt: "2026-12-08T10:00:00.000Z" });
  });

  it("returns the previous visit and advances the stored one", async () => {
    const first = setupAt("2026-12-08T10:00:00.000Z");
    const context = createMockRpcContext({ user: user("alice") });
    await call(first.router.recordHomeVisit, undefined, { context });
    const second = setupAt("2026-12-08T12:00:00.000Z", {
      store: first.store,
      rows: first.rows,
    });
    expect(await call(second.router.recordHomeVisit, undefined, { context })).toEqual({
      previousVisitAt: "2026-12-08T10:00:00.000Z",
    });
    expect(
      await call(second.router.getHomePreferences, undefined, { context }),
    ).toMatchObject({ lastVisitAt: "2026-12-08T12:00:00.000Z" });
  });

  it("treats a reload within a minute as the same visit", async () => {
    const first = setupAt("2026-12-08T10:00:00.000Z");
    const context = createMockRpcContext({ user: user("alice") });
    await call(first.router.recordHomeVisit, undefined, { context });
    const reload = setupAt("2026-12-08T10:00:20.000Z", {
      store: first.store,
      rows: first.rows,
    });
    expect(await call(reload.router.recordHomeVisit, undefined, { context })).toEqual({
      previousVisitAt: "2026-12-08T10:00:00.000Z",
    });
    expect(
      await call(reload.router.getHomePreferences, undefined, { context }),
    ).toMatchObject({ lastVisitAt: "2026-12-08T10:00:00.000Z" });
  });

  it("never reads or stamps another user's visit, and refuses a service", async () => {
    const first = setupAt("2026-12-08T10:00:00.000Z");
    await call(first.router.recordHomeVisit, undefined, {
      context: createMockRpcContext({ user: user("alice") }),
    });
    expect(
      await call(first.router.recordHomeVisit, undefined, {
        context: createMockRpcContext({ user: user("bob") }),
      }),
    ).toEqual({ previousVisitAt: null });
    await expect(
      call(first.router.recordHomeVisit, undefined, {
        context: createMockRpcContext({ user: { type: "service", pluginId: "x" } }),
      }),
    ).rejects.toThrow();
  });
});
