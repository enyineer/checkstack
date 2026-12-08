import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  CREATOR_VIEW_TTL_MS,
  createCreatorViewResolver,
  type CreatorViewCache,
} from "./creator-view";

/** A cache that loads once per user, like the shared cache within its TTL. */
function memoryCache(): CreatorViewCache & { ttls: number[]; loads: number } {
  const entries = new Map<string, unknown>();
  const cache = {
    ttls: [] as number[],
    loads: 0,
    async read({
      userId,
      ttlMs,
      load,
    }: Parameters<CreatorViewCache["read"]>[0]) {
      cache.ttls.push(ttlMs);
      if (!entries.has(userId)) {
        cache.loads++;
        entries.set(userId, await load());
      }
      return entries.get(userId) as Awaited<ReturnType<typeof load>>;
    },
  };
  return cache;
}

const principalSeen: AuthUser[] = [];

const enriched = {
  id: "u1",
  name: "Ada",
  roles: ["viewer"],
  accessRules: ["catalog.system.read"],
  teamIds: ["team-a"],
};

describe("createCreatorViewResolver", () => {
  it("resolves the creator's LIVE rules and teams, then their readable systems", async () => {
    const cache = memoryCache();
    const resolve = createCreatorViewResolver({
      authClient: { enrichUserPrincipal: async () => enriched },
      readableSystemIds: async ({ principal }) => {
        principalSeen.push(principal);
        return new Set(["s1", "s2"]);
      },
      cache,
    });

    const view = await resolve({ userId: "u1" });

    expect(view).toEqual({
      state: "known",
      userId: "u1",
      name: "Ada",
      roles: ["viewer"],
      accessRules: ["catalog.system.read"],
      teamIds: ["team-a"],
      readableSystemIds: new Set(["s1", "s2"]),
    });
    expect(principalSeen.at(-1)).toMatchObject({
      type: "user",
      id: "u1",
      accessRules: ["catalog.system.read"],
      teamIds: ["team-a"],
    });
    expect(cache.ttls).toEqual([CREATOR_VIEW_TTL_MS]);
  });

  it("reports a deleted user as gone", async () => {
    const resolve = createCreatorViewResolver({
      authClient: { enrichUserPrincipal: async () => null },
      readableSystemIds: async () => new Set(),
      cache: memoryCache(),
    });
    expect(await resolve({ userId: "ghost" })).toEqual({ state: "gone" });
  });

  it("keeps an unknown readable set unknown instead of empty", async () => {
    const resolve = createCreatorViewResolver({
      authClient: { enrichUserPrincipal: async () => enriched },
      readableSystemIds: async () => null,
      cache: memoryCache(),
    });
    expect(await resolve({ userId: "u1" })).toEqual({
      state: "known",
      userId: "u1",
      name: "Ada",
      roles: ["viewer"],
      accessRules: ["catalog.system.read"],
      teamIds: ["team-a"],
      readableSystemIds: null,
    });
  });

  it("serves repeated reads from the cache so a kiosk does not re-resolve every poll", async () => {
    const cache = memoryCache();
    const enrich = mock(async () => enriched);
    const resolve = createCreatorViewResolver({
      authClient: { enrichUserPrincipal: enrich },
      readableSystemIds: async () => new Set(["s1"]),
      cache,
    });
    await resolve({ userId: "u1" });
    await resolve({ userId: "u1" });
    expect(enrich).toHaveBeenCalledTimes(1);
    expect(cache.loads).toBe(1);
  });

  it("lets an auth failure propagate so the read fails closed", async () => {
    const resolve = createCreatorViewResolver({
      authClient: {
        enrichUserPrincipal: async () => {
          throw new Error("auth down");
        },
      },
      readableSystemIds: async () => new Set(),
      cache: memoryCache(),
    });
    await expect(resolve({ userId: "u1" })).rejects.toThrow("auth down");
  });
});
