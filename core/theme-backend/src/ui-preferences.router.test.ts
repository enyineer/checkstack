import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { Param, SQL } from "drizzle-orm";
import { type RealUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { buildUiPreferencesChanges, createThemeRouter } from "./router";

interface Row {
  userId: string;
  theme: string;
  density: string | null;
  reduceMotion: boolean | null;
  timeZone: string | null;
}

/** Pull the bound user id out of `eq(userThemePreference.userId, id)`. */
const userIdFromCondition = (condition: unknown): string => {
  if (!(condition instanceof SQL)) throw new Error("expected an SQL condition");
  const param = condition.queryChunks.find((chunk) => chunk instanceof Param);
  if (!(param instanceof Param) || typeof param.value !== "string") {
    throw new Error("expected a bound user id");
  }
  return param.value;
};

/**
 * Minimal in-memory stand-in for the drizzle calls the preference handlers
 * make, keyed by user id so the tests can prove per-user scoping.
 */
const createFakeDb = () => {
  const rows = new Map<string, Row>();
  const db = {
    select: () => ({
      from: () => ({
        where: (condition: unknown) => ({
          limit: async () => {
            const row = rows.get(userIdFromCondition(condition));
            return row
              ? [
                  {
                    density: row.density,
                    reduceMotion: row.reduceMotion,
                    timeZone: row.timeZone,
                  },
                ]
              : [];
          },
        }),
      }),
    }),
    insert: () => ({
      values: (
        values: Array<{
          userId: string;
          density?: string;
          reduceMotion?: boolean;
          timeZone?: string;
        }>,
      ) => ({
        onConflictDoUpdate: ({
          set,
        }: {
          set: { density?: string; reduceMotion?: boolean; timeZone?: string };
        }) => ({
          returning: async () => {
            const [value] = values;
            const existing = rows.get(value.userId);
            const next: Row = existing
              ? {
                  ...existing,
                  density: set.density ?? existing.density,
                  reduceMotion: set.reduceMotion ?? existing.reduceMotion,
                  timeZone: set.timeZone ?? existing.timeZone,
                }
              : {
                  userId: value.userId,
                  theme: "system",
                  density: value.density ?? null,
                  reduceMotion: value.reduceMotion ?? null,
                  timeZone: value.timeZone ?? null,
                };
            rows.set(value.userId, next);
            return [
              {
                density: next.density,
                reduceMotion: next.reduceMotion,
                timeZone: next.timeZone,
              },
            ];
          },
        }),
      }),
    }),
  };
  return { db, rows };
};

const user = (id: string): RealUser => ({
  type: "user",
  id,
  accessRules: [],
  roles: [],
});

const setup = () => {
  const { db, rows } = createFakeDb();
  const router = createThemeRouter(
    db as unknown as Parameters<typeof createThemeRouter>[0],
  );
  const contextFor = (id: string) => createMockRpcContext({ user: user(id) });
  return { router, rows, contextFor };
};

describe("theme router: ui preferences", () => {
  it("returns the defaults with saved=false for a user without preferences", async () => {
    const { router, contextFor } = setup();
    const result = await call(router.getUiPreferences, undefined, {
      context: contextFor("alice"),
    });
    expect(result).toEqual({
      density: "comfortable",
      reduceMotion: false,
      timeZone: "local",
      saved: false,
    });
  });

  it("stores and reads back the user's preferences", async () => {
    const { router, contextFor } = setup();
    const written = await call(
      router.setUiPreferences,
      { density: "compact", reduceMotion: true },
      { context: contextFor("alice") },
    );
    expect(written).toEqual({
      density: "compact",
      reduceMotion: true,
      timeZone: "local",
      saved: true,
    });

    const read = await call(router.getUiPreferences, undefined, {
      context: contextFor("alice"),
    });
    expect(read).toEqual({
      density: "compact",
      reduceMotion: true,
      timeZone: "local",
      saved: true,
    });
  });

  it("a partial update leaves the other field unchanged", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    await call(
      router.setUiPreferences,
      { density: "compact", reduceMotion: true },
      { context },
    );
    const result = await call(
      router.setUiPreferences,
      { reduceMotion: false },
      { context },
    );
    expect(result).toEqual({
      density: "compact",
      reduceMotion: false,
      timeZone: "local",
      saved: true,
    });
  });

  it("a first partial update fills the other field with its default", async () => {
    const { router, contextFor } = setup();
    const result = await call(
      router.setUiPreferences,
      { reduceMotion: true },
      { context: contextFor("alice") },
    );
    expect(result).toEqual({
      density: "comfortable",
      reduceMotion: true,
      timeZone: "local",
      saved: true,
    });
  });

  it("is scoped to the calling user", async () => {
    const { router, rows, contextFor } = setup();
    await call(
      router.setUiPreferences,
      { density: "compact" },
      { context: contextFor("alice") },
    );

    const bob = await call(router.getUiPreferences, undefined, {
      context: contextFor("bob"),
    });
    expect(bob).toEqual({
      density: "comfortable",
      reduceMotion: false,
      timeZone: "local",
      saved: false,
    });
    expect([...rows.keys()]).toEqual(["alice"]);
  });

  it("stores the time zone per user, shared by a partial update", async () => {
    const { router, contextFor } = setup();
    const context = contextFor("alice");
    const written = await call(
      router.setUiPreferences,
      { timeZone: "Europe/Berlin" },
      { context },
    );
    expect(written).toEqual({
      density: "comfortable",
      reduceMotion: false,
      timeZone: "Europe/Berlin",
      saved: true,
    });
    const after = await call(
      router.setUiPreferences,
      { density: "compact" },
      { context },
    );
    expect(after.timeZone).toBe("Europe/Berlin");
    const bob = await call(router.getUiPreferences, undefined, {
      context: contextFor("bob"),
    });
    expect(bob.timeZone).toBe("local");
  });

  it("rejects an unknown time zone", async () => {
    const { router, contextFor } = setup();
    await expect(
      call(
        router.setUiPreferences,
        { timeZone: "Nowhere/Land" },
        { context: contextFor("alice") },
      ),
    ).rejects.toThrow();
  });

  it("rejects an empty update", async () => {
    const { router, contextFor } = setup();
    await expect(
      call(router.setUiPreferences, {}, { context: contextFor("alice") }),
    ).rejects.toThrow();
  });

  it("rejects an unknown density", async () => {
    const { router, contextFor } = setup();
    await expect(
      call(
        router.setUiPreferences,
        // @ts-expect-error - invalid on purpose, the contract must reject it
        { density: "dense" },
        { context: contextFor("alice") },
      ),
    ).rejects.toThrow();
  });

  it("requires a signed-in user", async () => {
    const { router } = setup();
    const context = createMockRpcContext({ user: undefined });
    await expect(
      call(router.getUiPreferences, undefined, { context }),
    ).rejects.toThrow("Authentication required");
    await expect(
      call(router.setUiPreferences, { density: "compact" }, { context }),
    ).rejects.toThrow("Authentication required");
  });
});

describe("buildUiPreferencesChanges", () => {
  const now = new Date("2026-01-01T00:00:00Z");

  it("only includes the given fields", () => {
    expect(buildUiPreferencesChanges({ update: { density: "compact" }, now }))
      .toEqual({ density: "compact", updatedAt: now });
    expect(
      buildUiPreferencesChanges({ update: { reduceMotion: false }, now }),
    ).toEqual({ reduceMotion: false, updatedAt: now });
  });

  it("includes both fields when both are given", () => {
    expect(
      buildUiPreferencesChanges({
        update: { density: "comfortable", reduceMotion: true },
        now,
      }),
    ).toEqual({ density: "comfortable", reduceMotion: true, updatedAt: now });
  });
});
