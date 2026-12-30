import { describe, expect, it, beforeAll, afterAll } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { CacheProvider } from "@checkstack/cache-api";
import {
  createCachedPluginAssetLookup,
  createHostAssetHandler,
  invalidatePluginAssetRecord,
  localPluginAssetRecord,
  serveHostFile,
  servePluginAsset,
  type PluginAssetRecord,
} from "./frontend-static";
import {
  IMMUTABLE_CACHE_CONTROL,
  cacheControlForHostAsset,
  ifNoneMatchSatisfied,
  respondCacheable,
  strongEtag,
} from "./http-caching";

const memoryCache = (): CacheProvider & { store: Map<string, unknown> } => {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async <T>({ key, value }: { key: string; value: T; ttlMs?: number }) => {
      store.set(key, value);
    },
    delete: async ({ key }: { key: string }) => {
      store.delete(key);
    },
    deleteByPrefix: async () => 0,
    has: async ({ key }: { key: string }) => store.has(key),
  };
};

let dist: string;
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), "static-test-"));
  fs.mkdirSync(path.join(dist, "assets"));
  fs.writeFileSync(path.join(dist, "assets", "index-DxQ3k1aB.js"), "export{}");
  fs.writeFileSync(path.join(dist, "assets", "plain.js"), "export{}");
  fs.writeFileSync(path.join(dist, "favicon.svg"), "<svg/>");
});
afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

describe("http-caching helpers", () => {
  it("etag is deterministic and byte-derived", () => {
    const a = strongEtag({ bytes: new TextEncoder().encode("x") });
    expect(a).toBe(strongEtag({ bytes: new TextEncoder().encode("x") }));
    expect(a).not.toBe(strongEtag({ bytes: new TextEncoder().encode("y") }));
    expect(a.startsWith('"')).toBe(true);
  });
  it("matches If-None-Match lists, weak validators and *", () => {
    expect(ifNoneMatchSatisfied({ header: '"a", "b"', etag: '"b"' })).toBe(true);
    expect(ifNoneMatchSatisfied({ header: 'W/"b"', etag: '"b"' })).toBe(true);
    expect(ifNoneMatchSatisfied({ header: "*", etag: '"b"' })).toBe(true);
    expect(ifNoneMatchSatisfied({ header: '"c"', etag: '"b"' })).toBe(false);
    expect(ifNoneMatchSatisfied({ header: undefined, etag: '"b"' })).toBe(false);
  });
  it("respondCacheable answers 304 with no body", async () => {
    const app = new Hono();
    app.get("/", (c) =>
      respondCacheable({
        c,
        body: "<html/>",
        contentType: "text/html",
        cacheControl: "no-cache",
        etag: '"v1"',
      }),
    );
    const res = await app.request("/", { headers: { "If-None-Match": '"v1"' } });
    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
    expect(res.headers.get("ETag")).toBe('"v1"');
  });
});

describe("host /assets/* handler", () => {
  const build = () => {
    const app = new Hono();
    app.get("/assets/*", createHostAssetHandler({ frontendDistPath: dist }));
    app.get("/favicon.svg", (c) => serveHostFile({ c, filePath: path.join(dist, "favicon.svg") }));
    app.get("*", (c) => c.html("<spa/>"));
    return app;
  };

  it("serves a hashed asset immutably", async () => {
    const res = await build().request("/assets/index-DxQ3k1aB.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(IMMUTABLE_CACHE_CONTROL);
    expect(res.headers.get("Content-Type")).toContain("javascript");
  });

  it("revalidates an un-hashed asset with an ETag and answers 304", async () => {
    const app = build();
    const first = await app.request("/assets/plain.js");
    expect(first.headers.get("Cache-Control")).toBe("no-cache");
    const etag = first.headers.get("ETag");
    expect(etag).toBeTruthy();
    const second = await app.request("/assets/plain.js", {
      headers: { "If-None-Match": etag! },
    });
    expect(second.status).toBe(304);
  });

  it("404s a missing asset instead of falling back to the SPA html", async () => {
    const res = await build().request("/assets/index-gone0000.js");
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type") ?? "").not.toContain("text/html");
  });

  it("404s traversal attempts", async () => {
    const app = new Hono();
    app.get("/assets/*", createHostAssetHandler({ frontendDistPath: dist }));
    const res = await app.request("/assets/%2e%2e/favicon.svg");
    expect(res.status).toBe(404);
  });

  it("leaves /assets/plugins/* to the plugin route", async () => {
    const app = new Hono();
    app.get("/assets/*", createHostAssetHandler({ frontendDistPath: dist }));
    app.get("/assets/plugins/*", (c) => c.text("plugin-route"));
    const res = await app.request("/assets/plugins/@a/b/mf-manifest.json");
    expect(await res.text()).toBe("plugin-route");
  });

  it("root files are no-cache + ETag", async () => {
    const res = await build().request("/favicon.svg");
    expect(res.headers.get("Cache-Control")).toBe("no-cache");
    expect(res.headers.get("ETag")).toBeTruthy();
  });
});

describe("runtime plugin assets", () => {
  let pluginDir: string;
  beforeAll(() => {
    pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-test-"));
    fs.mkdirSync(path.join(pluginDir, "dist"));
    fs.writeFileSync(path.join(pluginDir, "dist", "chunk-AbCd1234.js"), "1");
    fs.writeFileSync(path.join(pluginDir, "dist", "mf-manifest.json"), "{}");
  });
  afterAll(() => fs.rmSync(pluginDir, { recursive: true, force: true }));

  const record = (): PluginAssetRecord => ({
    type: "frontend",
    version: "1.0.0",
    path: pluginDir,
    isUninstallable: true,
  });
  const run = async ({
    assetPath,
    requestedVersion,
    headers,
  }: {
    assetPath: string;
    requestedVersion?: string;
    headers?: Record<string, string>;
  }) => {
    const app = new Hono();
    app.get("/x", async (c) => {
      const res = await servePluginAsset({
        c,
        record: record(),
        requestedVersion,
        assetPath,
        hasFrontendPart: () => true,
      });
      return res ?? c.text("miss", 404);
    });
    return app.request("/x", { headers });
  };

  it("hashed chunk is immutable, manifest revalidates with ETag + 304", async () => {
    const chunk = await run({ assetPath: "chunk-AbCd1234.js" });
    expect(chunk.headers.get("Cache-Control")).toBe(IMMUTABLE_CACHE_CONTROL);
    const manifest = await run({ assetPath: "mf-manifest.json" });
    expect(manifest.headers.get("Cache-Control")).toBe("no-cache");
    const etag = manifest.headers.get("ETag")!;
    const again = await run({
      assetPath: "mf-manifest.json",
      headers: { "If-None-Match": etag },
    });
    expect(again.status).toBe(304);
  });

  it("serves the version and directory of this instance, not the shared row", () => {
    const shared = { ...record(), version: "1.1.0", path: "/other/pod" };
    const local = (servedVersion: string | undefined) =>
      localPluginAssetRecord({
        name: "@a/b",
        record: shared,
        servedVersion: () => servedVersion,
        packageDir: () => pluginDir,
      });
    expect(local("1.0.0")).toEqual(record());
    expect(local(undefined)).toBeUndefined();
  });

  it("misses on a stale version or a missing file", async () => {
    expect((await run({ assetPath: "chunk-AbCd1234.js", requestedVersion: "0.9.0" })).status).toBe(404);
    expect((await run({ assetPath: "nope.js" })).status).toBe(404);
  });

  it("caches the lookup on the shared cache and invalidates it", async () => {
    const cache = memoryCache();
    let loads = 0;
    const lookup = createCachedPluginAssetLookup({
      cache,
      load: async () => {
        loads += 1;
        return record();
      },
    });
    await lookup({ name: "@a/b" });
    await lookup({ name: "@a/b" });
    expect(loads).toBe(1);
    await invalidatePluginAssetRecord({ cache, name: "@a/b" });
    await lookup({ name: "@a/b" });
    expect(loads).toBe(2);
  });

  it("does not cache a miss", async () => {
    const cache = memoryCache();
    let loads = 0;
    const lookup = createCachedPluginAssetLookup({
      cache,
      load: async () => {
        loads += 1;
        return undefined;
      },
    });
    await lookup({ name: "x" });
    await lookup({ name: "x" });
    expect(loads).toBe(2);
  });
});

describe("cacheControlForHostAsset", () => {
  it("is immutable only for hashed names", () => {
    expect(cacheControlForHostAsset({ fileName: "a-12345678.css" })).toBe(IMMUTABLE_CACHE_CONTROL);
    expect(cacheControlForHostAsset({ fileName: "a.css" })).toBe("no-cache");
  });
});
