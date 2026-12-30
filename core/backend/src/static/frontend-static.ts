/**
 * Request handlers for the statically served frontend: the host bundle's
 * `/assets/*`, its root files, and the runtime-plugin remotes. Split from
 * `index.ts` so the caching + 404 rules are unit-testable (see
 * `frontend-static.test.ts` and the repo guard `static-assets.guard.test.ts`).
 */
import fs from "node:fs";
import path from "node:path";
import type { Context, Next } from "hono";
import type { CacheProvider } from "@checkstack/cache-api";
import {
  cacheControlForHostAsset,
  REVALIDATE_CACHE_CONTROL,
  respondCacheable,
  strongEtag,
} from "./http-caching";

/** Content types for runtime-plugin assets (Bun's `file.type` for the host). */
const PLUGIN_ASSET_CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".map": "application/json",
  ".wasm": "application/wasm",
};

/**
 * Serve a file from the host's dist directory with the right caching headers.
 * `cacheControl` defaults to "revalidate with a content ETag"; hashed assets
 * pass the immutable policy (no ETag needed: the name IS the version).
 */
export async function serveHostFile({
  c,
  filePath,
  cacheControl = REVALIDATE_CACHE_CONTROL,
}: {
  c: Context;
  filePath: string;
  cacheControl?: string;
}): Promise<Response> {
  const file = Bun.file(filePath);
  const bytes = await file.arrayBuffer();
  const immutable = cacheControl !== REVALIDATE_CACHE_CONTROL;
  return respondCacheable({
    c,
    body: bytes,
    contentType: file.type,
    cacheControl,
    etag: immutable ? undefined : strongEtag({ bytes }),
  });
}

/**
 * `GET /assets/*` of the host bundle. A hit is served (hashed => immutable). A
 * miss under `/assets/plugins/` falls through to the runtime-plugin route; any
 * OTHER miss is a hard 404 - never the SPA `index.html` fallback, because a
 * stale page whose HTML names a deleted hash would otherwise execute HTML as a
 * JS module (and cache that answer).
 */
export function createHostAssetHandler({
  frontendDistPath,
}: {
  frontendDistPath: string;
}) {
  const assetsRoot = path.join(frontendDistPath, "assets");
  return async (c: Context, next: Next) => {
    const assetPath = c.req.path.replace(/^\/assets\//, "");
    if (assetPath.startsWith("plugins/")) return next();
    const filePath = path.join(assetsRoot, assetPath);
    if (
      !assetPath ||
      assetPath.includes("..") ||
      !filePath.startsWith(assetsRoot + path.sep)
    ) {
      return c.text("Not Found", 404);
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return c.text("Not Found", 404);
    }
    return serveHostFile({
      c,
      filePath,
      cacheControl: cacheControlForHostAsset({
        fileName: path.basename(filePath),
      }),
    });
  };
}

/** What the runtime-plugin asset route needs from a `plugins` row. */
export interface PluginAssetRecord {
  type: string;
  version: string;
  path: string;
  /** A plugin installed at runtime, not one of the platform's own. */
  isUninstallable: boolean;
}

/** Looks up a plugin's row by package name. */
export type PluginAssetLookup = (args: {
  name: string;
}) => Promise<PluginAssetRecord | undefined>;

const PLUGIN_ASSET_CACHE_TTL_MS = 60_000;

/** Shared-cache key of one plugin's asset record. */
export const pluginAssetCacheKey = ({ name }: { name: string }) =>
  `plugin-asset:${name}`;

/**
 * Wrap a DB lookup in the SHARED platform cache (never a pod-local map): the
 * row changes only on install / update / uninstall, which delete the entry for
 * every pod at once (see {@link invalidatePluginAssetRecord}). The TTL is only
 * a backstop for a missed invalidation. Misses are not cached.
 */
export function createCachedPluginAssetLookup({
  cache,
  load,
}: {
  cache: CacheProvider;
  load: PluginAssetLookup;
}): PluginAssetLookup {
  return async ({ name }) => {
    const key = pluginAssetCacheKey({ name });
    const hit = await cache.get<PluginAssetRecord>({ key });
    if (hit) return hit;
    const record = await load({ name });
    if (record)
      await cache.set({ key, value: record, ttlMs: PLUGIN_ASSET_CACHE_TTL_MS });
    return record;
  };
}

/** Drop a plugin's cached record on every pod (shared cache delete). */
export async function invalidatePluginAssetRecord({
  cache,
  name,
}: {
  cache: CacheProvider;
  name: string;
}): Promise<void> {
  await cache.delete({ key: pluginAssetCacheKey({ name }) });
}

/**
 * What THIS instance can serve of a plugin. An installed plugin is served from
 * the version running here and from this instance's own runtime directory: the
 * shared row names what the cluster should run (after an upgrade that failed
 * here that is another version) and the path of the instance that installed it.
 */
export function localPluginAssetRecord({
  record,
  servedVersion,
  packageDir,
  name,
}: {
  record: PluginAssetRecord | undefined;
  /** The version running here; `undefined` when the plugin does not run here. */
  servedVersion: (args: { name: string; version: string }) => string | undefined;
  packageDir: () => string;
  name: string;
}): PluginAssetRecord | undefined {
  if (!record?.isUninstallable) return record;
  const version = servedVersion({ name, version: record.version });
  if (version === undefined) return undefined;
  return { ...record, version, path: packageDir() };
}

/**
 * Handler for one parsed runtime-plugin asset request. Returns `undefined` when
 * the request is not servable (caller falls through with `next()`).
 */
export async function servePluginAsset({
  c,
  record,
  requestedVersion,
  assetPath,
  hasFrontendPart,
}: {
  c: Context;
  record: PluginAssetRecord | undefined;
  requestedVersion: string | undefined;
  assetPath: string;
  hasFrontendPart: (args: { type: string }) => boolean;
}): Promise<Response | undefined> {
  if (!record || !hasFrontendPart({ type: record.type })) return undefined;
  // A page still holding an older version asks for that version's URLs:
  // answer 404 rather than mix the new version's files into the old code.
  if (requestedVersion !== undefined && requestedVersion !== record.version) {
    return undefined;
  }
  const distDir = path.join(record.path, "dist");
  const filePath = path.join(distDir, assetPath);
  if (!filePath.startsWith(distDir + path.sep)) return undefined;
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return undefined;
  }
  const bytes = await Bun.file(filePath).arrayBuffer();
  const cacheControl = cacheControlForHostAsset({
    fileName: path.basename(filePath),
  });
  return respondCacheable({
    c,
    body: bytes,
    contentType:
      PLUGIN_ASSET_CONTENT_TYPES[path.extname(filePath)] ??
      "application/octet-stream",
    cacheControl,
    etag:
      cacheControl === REVALIDATE_CACHE_CONTROL
        ? strongEtag({ bytes })
        : undefined,
  });
}
