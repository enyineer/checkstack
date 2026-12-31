import { sharedState } from "./shared-state";
import { pluginError } from "./plugin-errors";
import type { PluginMetadata } from "./plugin-metadata";

/**
 * Per-plugin API contract versioning.
 *
 * Every plugin's RPC contract carries its own integer version (default `1`).
 * A version is served at `/api/<pluginId>/v<N>/...` (oRPC wire protocol) and
 * `/rest/<pluginId>/v<N>/...` (REST / OpenAPI). The unversioned paths
 * `/api/<pluginId>/...` and `/rest/<pluginId>/...` are a PERMANENT alias of v1,
 * so every pre-1.0 URL keeps working.
 *
 * A plugin author never wires any of this by hand: declaring `apiVersion` on
 * the plugin metadata (or registering an extra router with an explicit
 * version) is all it takes for the oRPC endpoint, the REST endpoint, OpenAPI,
 * the SDK, api-docs and the contract-snapshot check to pick it up.
 */
export const DEFAULT_API_VERSION = 1;

/** Matches a path segment such as `v1` or `v12` (no leading zero, no `v0`). */
const VERSION_SEGMENT_REGEX = /^v([1-9]\d*)$/;

/** Parse a `v<N>` path segment; `undefined` when the segment is not one. */
export function parseApiVersionSegment(segment: string): number | undefined {
  const match = VERSION_SEGMENT_REGEX.exec(segment);
  return match ? Number(match[1]) : undefined;
}

/** `v<N>` for a version number. */
export function formatApiVersionSegment({
  version,
}: {
  version: number;
}): string {
  return `v${version}`;
}

/** The version a plugin declares for its contract (default 1). */
export function resolveApiVersion({
  metadata,
}: {
  metadata: Pick<PluginMetadata, "apiVersion">;
}): number {
  const declared = metadata.apiVersion ?? DEFAULT_API_VERSION;
  if (!Number.isInteger(declared) || declared < 1) {
    throw pluginError({ code: "CSP412", message: `Invalid apiVersion ${String(declared)}: must be a positive integer` });
  }
  return declared;
}

export type ApiProtocolPrefix = "/api" | "/rest";

/**
 * Versioned base path of a plugin contract, e.g. `/api/catalog/v1`. Used by
 * every client (frontend, backend `rpcClient`, SDK) so they all address the
 * contract version they were built against.
 */
export function buildVersionedApiPath({
  prefix,
  pluginId,
  version,
}: {
  prefix: ApiProtocolPrefix;
  pluginId: string;
  version: number;
}): string {
  return `${prefix}/${pluginId}/${formatApiVersionSegment({ version })}`;
}

/**
 * Internal key under which a plugin's router/contract for one version is held.
 * Version 1 is keyed by the bare pluginId (so the long-standing
 * `Map<pluginId, router>` shape stays valid); every other version is
 * `<pluginId>@v<N>`.
 */
export function apiRouterKey({
  pluginId,
  version,
}: {
  pluginId: string;
  version: number;
}): string {
  return version === DEFAULT_API_VERSION
    ? pluginId
    : `${pluginId}@${formatApiVersionSegment({ version })}`;
}

/** Inverse of {@link apiRouterKey}. */
export function parseApiRouterKey({ key }: { key: string }): {
  pluginId: string;
  version: number;
} {
  const at = key.indexOf("@");
  if (at === -1) return { pluginId: key, version: DEFAULT_API_VERSION };
  const version = parseApiVersionSegment(key.slice(at + 1));
  if (version === undefined) {
    return { pluginId: key, version: DEFAULT_API_VERSION };
  }
  return { pluginId: key.slice(0, at), version };
}

/**
 * Split a request path into the plugin, the requested version and the
 * remaining procedure path.
 *
 * `/api/catalog/v2/listSystems` -> { pluginId: "catalog", version: 2, versioned: true, rest: "/listSystems" }
 * `/api/catalog/listSystems`    -> { pluginId: "catalog", version: 1, versioned: false, rest: "/listSystems" }
 */
export function splitVersionedApiPath({
  pathname,
  prefix,
}: {
  pathname: string;
  prefix: ApiProtocolPrefix;
}):
  | { pluginId: string; version: number; versioned: boolean; rest: string }
  | undefined {
  if (!pathname.startsWith(`${prefix}/`)) return undefined;
  const segments = pathname.slice(prefix.length + 1).split("/");
  const pluginId = segments[0];
  if (!pluginId) return undefined;
  const second = segments[1];
  const version =
    second === undefined ? undefined : parseApiVersionSegment(second);
  if (version === undefined) {
    return {
      pluginId,
      version: DEFAULT_API_VERSION,
      versioned: false,
      rest: segments.length > 1 ? `/${segments.slice(1).join("/")}` : "",
    };
  }
  return {
    pluginId,
    version,
    versioned: true,
    rest: segments.length > 2 ? `/${segments.slice(2).join("/")}` : "",
  };
}

/**
 * Normalize a versioned API path to its unversioned form:
 * `/api/statuspage/v1/getPublishedStatusPage` -> `/api/statuspage/getPublishedStatusPage`.
 * Unversioned paths are returned unchanged. Allow-lists keyed on
 * `/api/<pluginId>/<procedure>` (the public-host allow-list) use this so they
 * hold for every contract version without being re-declared per version.
 */
export function stripApiVersionFromPath({
  pathname,
}: {
  pathname: string;
}): string {
  for (const prefix of ["/api", "/rest"] as const) {
    const split = splitVersionedApiPath({ pathname, prefix });
    if (split?.versioned) return `${prefix}/${split.pluginId}${split.rest}`;
  }
  return pathname;
}

/** The version a client definition was built against. */
export function clientDefinitionVersion({
  def,
}: {
  def: { version?: number };
}): number {
  return def.version ?? DEFAULT_API_VERSION;
}

// -----------------------------------------------------------------------------
// Declared client versions
// -----------------------------------------------------------------------------

/**
 * `pluginId -> version` declared by `createClientDefinition`. The frontend's
 * root oRPC client (a single nested client keyed by pluginId, which the
 * TanStack Query utils and their `[pluginId]` query keys are built on) reads it
 * to address each plugin at its contract version, so nobody wires a version by
 * hand: declaring it on the plugin metadata is enough.
 */
const declaredClientVersions = sharedState({
  key: "common.declaredClientVersions",
  create: () => new Map<string, number>(),
});

/** Record the contract version a client definition was built against. */
export function declareClientApiVersion({
  pluginId,
  version,
}: {
  pluginId: string;
  version: number;
}): void {
  declaredClientVersions.set(pluginId, version);
}

/** The declared contract version for a plugin (default 1 when none declared). */
export function getDeclaredClientApiVersion({
  pluginId,
}: {
  pluginId: string;
}): number {
  return declaredClientVersions.get(pluginId) ?? DEFAULT_API_VERSION;
}

/**
 * Insert the `/v<N>` segment after the plugin id of an `/api/<pluginId>/...`
 * URL, using the plugin's declared client version. URLs that are already
 * versioned, or that are not under `apiBasePath`, are returned unchanged.
 */
export function versionApiUrl({
  url,
  apiBasePath,
}: {
  url: URL;
  apiBasePath: string;
}): URL {
  const base = apiBasePath.endsWith("/") ? apiBasePath : `${apiBasePath}/`;
  if (!url.pathname.startsWith(base)) return url;
  const segments = url.pathname.slice(base.length).split("/");
  const pluginId = segments[0];
  if (!pluginId) return url;
  if (segments[1] !== undefined && parseApiVersionSegment(segments[1])) {
    return url;
  }
  const version = getDeclaredClientApiVersion({ pluginId });
  const next = new URL(url);
  next.pathname = `${base}${pluginId}/v${version}${
    segments.length > 1 ? `/${segments.slice(1).join("/")}` : ""
  }`;
  return next;
}
