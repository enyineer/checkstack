import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type RealUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  resolveStoredHomePreferences,
  type SetHomePreferencesInput,
} from "@checkstack/triage-common";
import {
  buildHomePreferencesChanges,
  type HomePreferencesStore,
} from "./home-preferences-store";
import { createTriageRouter } from "./router";

/** In-memory store keyed by user id, with the real store's update rule. */
const createFakeStore = () => {
  const rows = new Map<string, { scope: string | null }>();
  const store: HomePreferencesStore = {
    async get({ userId }) {
      return resolveStoredHomePreferences({ scope: rows.get(userId)?.scope });
    },
    async update({ userId, changes, now = new Date() }) {
      const columns = buildHomePreferencesChanges({ changes, now });
      const next = { scope: columns.scope };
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

  it("writes the scope and the touched timestamp", () => {
    const changes: SetHomePreferencesInput = { scope: "teams" };
    expect(buildHomePreferencesChanges({ changes, now })).toEqual({
      scope: "teams",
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
    ).toEqual({ scope: null, saved: false });
  });

  it("stores and reads back the user's own preferences", async () => {
    const { router, contextFor } = setup();
    const written = await call(
      router.setHomePreferences,
      { scope: "teams" },
      { context: contextFor("alice") },
    );
    expect(written).toEqual({ scope: "teams", saved: true });
    expect(
      await call(router.getHomePreferences, undefined, {
        context: contextFor("alice"),
      }),
    ).toEqual({ scope: "teams", saved: true });
  });

  it("a later update replaces the scope", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await call(router.setHomePreferences, { scope: "all" }, { context });
    expect(
      await call(router.setHomePreferences, { scope: "starred" }, { context }),
    ).toEqual({ scope: "starred", saved: true });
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
    ).toEqual({ scope: null, saved: false });

    // Bob's write lands on Bob's row only.
    await call(
      router.setHomePreferences,
      { scope: "starred" },
      { context: contextFor("bob") },
    );
    expect(rows.get("alice")).toEqual({ scope: "all" });
    expect(rows.get("bob")).toEqual({ scope: "starred" });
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
        { scope: "everyone" } as never,
        { context },
      ),
    ).rejects.toThrow();
    await expect(
      call(router.setHomePreferences, { view: "dashboard" } as never, {
        context,
      }),
    ).rejects.toThrow();
  });
});
