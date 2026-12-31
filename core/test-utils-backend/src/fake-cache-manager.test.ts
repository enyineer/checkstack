import { describe, expect, it } from "bun:test";
import { createFakeCacheManager } from "./fake-cache-manager";

describe("createFakeCacheManager", () => {
  it("keeps a value until its TTL ends", async () => {
    let at = 0;
    const cache = createFakeCacheManager({ now: () => at }).getProvider();
    await cache.set({ key: "a", value: { n: 1 }, ttlMs: 10 });
    expect(await cache.get<{ n: number }>({ key: "a" })).toEqual({ n: 1 });
    at = 10;
    expect(await cache.get({ key: "a" })).toBeUndefined();
    expect(await cache.has({ key: "a" })).toBe(false);
  });

  it("removes a key and a family of keys", async () => {
    const manager = createFakeCacheManager();
    const cache = manager.getProvider();
    for (const key of ["p:item:1", "p:item:2", "p:list"]) {
      await cache.set({ key, value: key });
    }
    await cache.delete({ key: "p:list" });
    expect(await cache.deleteByPrefix({ prefix: "p:item:" })).toBe(2);
    expect(manager.entries.size).toBe(0);
  });
});
