import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type RealUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import {
  resolveStoredHomePreferences,
  type SetHomePreferencesInput,
} from "@checkstack/triage-common";
import {
  buildHomePreferencesChanges,
  type HomePreferencesStore,
} from "./home-preferences-store";
import { createTriageRouter } from "./router";

/** In-memory store keyed by user id, with the real store's partial-update rule. */
const createFakeStore = () => {
  const rows = new Map<string, { view: string | null; scope: string | null }>();
  const store: HomePreferencesStore = {
    async get({ userId }) {
      const row = rows.get(userId);
      return resolveStoredHomePreferences({ view: row?.view, scope: row?.scope });
    },
    async update({ userId, changes, now = new Date() }) {
      const columns = buildHomePreferencesChanges({ changes, now });
      const row = rows.get(userId) ?? { view: null, scope: null };
      const next = {
        view: columns.view ?? row.view,
        scope: columns.scope ?? row.scope,
      };
      rows.set(userId, next);
      return resolveStoredHomePreferences(next);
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

  it("includes only the fields passed", () => {
    expect(buildHomePreferencesChanges({ changes: { view: "triage" }, now })).toEqual({
      view: "triage",
      updatedAt: now,
    });
    expect(buildHomePreferencesChanges({ changes: { scope: "all" }, now })).toEqual({
      scope: "all",
      updatedAt: now,
    });
  });

  it("includes both fields when both are passed", () => {
    const changes: SetHomePreferencesInput = { view: "dashboard", scope: "teams" };
    expect(buildHomePreferencesChanges({ changes, now })).toEqual({
      ...changes,
      updatedAt: now,
    });
  });
});

describe("triage router: home preferences", () => {
  it("returns nothing saved for a user without a row", async () => {
    const { router, contextFor } = setup();
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("alice"),
      }),
    ).toEqual({ view: null, scope: null, saved: false });
  });

  it("stores and reads back the user's own preferences", async () => {
    const { router, contextFor } = setup();
    const written = await call(
      router.setHomePreferences,
      { view: "dashboard", scope: "teams" },
      { context: contextFor("alice") },
    );
    expect(written).toEqual({ view: "dashboard", scope: "teams", saved: true });
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("alice"),
      }),
    ).toEqual({ view: "dashboard", scope: "teams", saved: true });
  });

  it("a partial update leaves the other field unchanged", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await call(
      router.setHomePreferences,
      { view: "dashboard", scope: "all" },
      { context },
    );
    expect(
      await call(router.setHomePreferences, { scope: "starred" }, { context }),
    ).toEqual({ view: "dashboard", scope: "starred", saved: true });
  });

  it("never reads or writes another user's row", async () => {
    const { router, rows, contextFor } = setup();
    await call(
      router.setHomePreferences,
      { view: "dashboard", scope: "all" },
      { context: contextFor("alice") },
    );

    // Bob sees nothing of Alice's choice.
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("bob"),
      }),
    ).toEqual({ view: null, scope: null, saved: false });

    // Bob's write lands on Bob's row only.
    await call(
      router.setHomePreferences,
      { scope: "starred" },
      { context: contextFor("bob") },
    );
    expect(rows.get("alice")).toEqual({ view: "dashboard", scope: "all" });
    expect(rows.get("bob")).toEqual({ view: null, scope: "starred" });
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

  it("rejects an empty or invalid update", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await expect(
      call(router.setHomePreferences, {}, { context }),
    ).rejects.toThrow();
    await expect(
      call(
        router.setHomePreferences,
        { scope: "everyone" } as never,
        { context },
      ),
    ).rejects.toThrow();
  });
});
