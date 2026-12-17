/**
 * Repo guard for the bug class "hashed assets served without immutable caching
 * / a missing asset falls back to HTML". It pins how `index.ts` wires static
 * serving and (when a frontend build exists) that every built asset is
 * classified by the cache policy the way the server will serve it.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { createHostAssetHandler } from "./frontend-static";
import {
  IMMUTABLE_CACHE_CONTROL,
  REVALIDATE_CACHE_CONTROL,
  cacheControlForHostAsset,
} from "./http-caching";
const indexSource = fs.readFileSync(
  path.resolve(import.meta.dir, "../index.ts"),
  "utf8",
);

describe("static asset serving guard", () => {
  it("serves /assets/* through the hard-404 host asset handler", () => {
    expect(indexSource).toMatch(
      /app\.get\("\/assets\/\*",\s*createHostAssetHandler\(/,
    );
  });

  it("never serves frontend files with ad-hoc, header-less responses", () => {
    // Every static response goes through serveHostFile / respondCacheable /
    // servePluginAsset, which own Cache-Control + ETag.
    const start = indexSource.indexOf("const frontendDistPath");
    const frontendBlock = indexSource.slice(
      start,
      indexSource.indexOf("const init = async"),
    );
    expect(start).toBeGreaterThan(0);
    expect(frontendBlock).not.toMatch(/\.arrayBuffer\(\)/);
    expect(frontendBlock).not.toMatch(/c\.header\("Content-Type"/);
    const pluginRoute = indexSource.slice(
      indexSource.indexOf('app.use("/assets/plugins/*"'),
    );
    expect(pluginRoute.slice(0, 900)).not.toMatch(/readFileSync/);
  });

  it("serves the bootstrapped HTML revalidated with an ETag of the final bytes", () => {
    expect(indexSource).toMatch(/cacheControl: REVALIDATE_CACHE_CONTROL/);
    expect(indexSource).toMatch(/etag: strongEtag\(/);
  });

  it("caches the runtime-plugin lookup on the shared platform cache only", () => {
    expect(indexSource).toMatch(/createScopedCache\(\{\s*pluginId: "core\.plugin-assets"/);
    expect(indexSource).toMatch(/invalidatePluginAssetRecord/);
  });
});

/**
 * The wiring checks above prove the handler is mounted; these prove it BEHAVES.
 * Removing the immutable header from a hashed asset, or turning the hard 404 of
 * a missing asset into the SPA html fallback, must fail HERE (not only in the
 * handler's unit test), because both are silent in the browser until a deploy.
 */
describe("static asset serving guard: behaviour", () => {
  let dist: string;
  beforeAll(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), "static-guard-"));
    fs.mkdirSync(path.join(dist, "assets"));
    fs.writeFileSync(path.join(dist, "assets", "index-Ab3dE9xQ.js"), "export{}");
  });
  afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

  const app = () => {
    const hono = new Hono();
    hono.get("/assets/*", createHostAssetHandler({ frontendDistPath: dist }));
    hono.get("*", (c) => c.html("<spa/>"));
    return hono;
  };

  it("serves a content-hashed asset with the immutable header", async () => {
    const res = await app().request("/assets/index-Ab3dE9xQ.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("immutable");
    expect(res.headers.get("Cache-Control")).toBe(IMMUTABLE_CACHE_CONTROL);
  });

  it("answers a missing asset with a 404, never the SPA html", async () => {
    const res = await app().request("/assets/index-Gone0000.js");
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("<spa/>");
  });

  it("classifies every asset of a real frontend build by the policy the server applies", () => {
    const assetsDir = path.resolve(import.meta.dir, "../../../frontend/dist/assets");
    if (!fs.existsSync(assetsDir)) return; // no build in this checkout
    const files = fs
      .readdirSync(assetsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    for (const fileName of files) {
      const policy = cacheControlForHostAsset({ fileName });
      expect([IMMUTABLE_CACHE_CONTROL, REVALIDATE_CACHE_CONTROL]).toContain(policy);
    }
    // A Vite build hashes everything it emits: the bulk must be immutable.
    const immutable = files.filter(
      (fileName) => cacheControlForHostAsset({ fileName }) === IMMUTABLE_CACHE_CONTROL,
    );
    expect(immutable.length).toBeGreaterThan(files.length / 2);
  });
});
