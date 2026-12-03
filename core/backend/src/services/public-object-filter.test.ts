import { describe, expect, it, mock } from "bun:test";
import { filterPublicObjectIds } from "./public-object-filter";

const noop = () => {};

describe("filterPublicObjectIds (anonymous privacy filter)", () => {
  it("drops private ids and keeps public ones in order", async () => {
    const result = await filterPublicObjectIds({
      objectIds: ["a", "private", "b"],
      readCachedPrivateIds: async () => ["private"],
      loadPrivateIds: async () => [],
      onCacheError: noop,
      onLoadError: noop,
    });
    expect(result).toEqual(["a", "b"]);
  });

  it("serves a cache hit without calling auth-backend", async () => {
    const load = mock(async () => ["a"]);
    const result = await filterPublicObjectIds({
      objectIds: ["a", "b"],
      readCachedPrivateIds: async () => [],
      loadPrivateIds: load,
      onCacheError: noop,
      onLoadError: noop,
    });
    expect(result).toEqual(["a", "b"]);
    expect(load).not.toHaveBeenCalled();
  });

  it("loads from auth-backend on a miss", async () => {
    const result = await filterPublicObjectIds({
      objectIds: ["a", "b"],
      readCachedPrivateIds: async () => undefined,
      loadPrivateIds: async () => ["b"],
      onCacheError: noop,
      onLoadError: noop,
    });
    expect(result).toEqual(["a"]);
  });

  it("falls back to auth-backend when the cache read throws", async () => {
    const onCacheError = mock(noop);
    const result = await filterPublicObjectIds({
      objectIds: ["a", "b"],
      readCachedPrivateIds: () => Promise.reject(new Error("redis down")),
      loadPrivateIds: async () => ["a"],
      onCacheError,
      onLoadError: noop,
    });
    expect(result).toEqual(["b"]);
    expect(onCacheError).toHaveBeenCalledTimes(1);
  });

  it("fails closed (hides everything) when auth-backend is unreachable", async () => {
    const onLoadError = mock(noop);
    const result = await filterPublicObjectIds({
      objectIds: ["a", "b"],
      readCachedPrivateIds: async () => undefined,
      loadPrivateIds: () => Promise.reject(new Error("s2s down")),
      onCacheError: noop,
      onLoadError,
    });
    expect(result).toEqual([]);
    expect(onLoadError).toHaveBeenCalledTimes(1);
  });

  it("short-circuits an empty candidate list", async () => {
    const load = mock(async () => []);
    expect(
      await filterPublicObjectIds({
        objectIds: [],
        readCachedPrivateIds: async () => undefined,
        loadPrivateIds: load,
        onCacheError: noop,
        onLoadError: noop,
      }),
    ).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });
});
