import { z } from "zod";
import { PackageSearchHitSchema } from "@checkstack/script-packages-common";
import type { RegistryRequestConfig } from "./registry-request-config";

/**
 * Backend-proxied npm registry client for live package-name search and
 * version lookup, reusing the SAME configured registry + auth the install
 * path uses.
 *
 * This MUST run server-side: the registry can be private (server-side-only
 * auth token the client never sees) and browsers can't reach arbitrary
 * registries (CORS). The auth token is sent as `Authorization: Bearer`
 * only when present and is NEVER included in any thrown error message.
 *
 * Small in-memory TTL cache: a best-effort, pod-local READ cache to be kind
 * to rate-limited registries. It is explicitly NOT a source of truth and
 * never authoritative state (per the state-and-scale rule) - a cache miss
 * on another pod simply re-fetches. Search/versions are non-authoritative
 * reads, so pod-local divergence is harmless.
 */

/** Network/registry failure the router maps to an ORPCError. */
export class RegistryClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryClientError";
  }
}

const DEFAULT_TIMEOUT_MS = 5000;
const MAX_SEARCH_SIZE = 25;
const CACHE_TTL_MS = 45_000;

export interface PackageSearchResult {
  name: string;
  version?: string;
  description?: string;
}

// ─── Registry response schemas (validate ALL external input) ───────────────

const SearchResponseSchema = z.object({
  objects: z
    .array(
      z.object({
        package: z.object({
          name: z.string(),
          version: z.string().optional(),
          description: z.string().optional(),
        }),
      }),
    )
    .default([]),
});

const PackumentSchema = z.object({
  versions: z.record(z.string(), z.unknown()).default({}),
  "dist-tags": z.record(z.string(), z.string()).default({}),
});

// ─── Pod-local best-effort read cache (NOT a source of truth) ──────────────

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

function makeCache<T>() {
  const store = new Map<string, CacheEntry<T>>();
  return {
    get(key: string, now: number): T | undefined {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (hit.expiresAt <= now) {
        store.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key: string, value: T, now: number): void {
      store.set(key, { value, expiresAt: now + CACHE_TTL_MS });
    },
  };
}

const searchCache = makeCache<PackageSearchResult[]>();
const versionsCache = makeCache<{
  versions: string[];
  distTags?: Record<string, string>;
}>();

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Trim a single trailing slash so URL joins don't double up. */
function trimTrailingSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

/**
 * Pick the registry URL for a (possibly scoped) package name: a scoped name
 * uses its matching `scopedRegistries` entry if present, else the base
 * registry. Mirrors the scope-keyed overrides the npmrc renderer emits.
 */
export function registryForName({
  name,
  registry,
}: {
  name: string;
  registry: RegistryRequestConfig;
}): { registryUrl: string; authToken?: string } {
  if (name.startsWith("@")) {
    const scope = name.slice(0, name.indexOf("/"));
    const match = registry.scopedRegistries.find((s) => s.scope === scope);
    if (match) return match;
  }
  return registry;
}

/** The address of {@link registryForName}. */
export function registryUrlForName(input: {
  name: string;
  registry: RegistryRequestConfig;
}): string {
  return registryForName(input).registryUrl;
}

/** URL-encode a package name; `@scope/x` → `@scope%2Fx` (packument path). */
function encodePackageName(name: string): string {
  return name.startsWith("@")
    ? `@${encodeURIComponent(name.slice(1))}`
    : encodeURIComponent(name);
}

function authHeaders(authToken: string | undefined): HeadersInit {
  const headers: Record<string, string> = { accept: "application/json" };
  if (authToken) {
    headers.authorization = `Bearer ${authToken}`;
  }
  return headers;
}

/**
 * `fetch` with an AbortController timeout. Errors are normalized to a
 * {@link RegistryClientError} whose message NEVER contains the auth token
 * (we only surface the URL + status / a generic network message).
 */
async function fetchJson({
  url,
  authToken,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: {
  url: string;
  /** The token of the registry `url` belongs to. */
  authToken?: string;
  timeoutMs?: number;
}): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: authHeaders(authToken),
      signal: controller.signal,
    });
  } catch {
    // Surface a generic message only - never echo headers/token. We key the
    // timeout vs. generic-network distinction off the controller's own
    // `aborted` flag rather than inspecting the thrown error.
    const reason = controller.signal.aborted
      ? "request timed out"
      : "network error";
    throw new RegistryClientError(`Registry request failed: ${reason}.`);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new RegistryClientError(
      `Registry responded with HTTP ${response.status}.`,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new RegistryClientError("Registry returned a non-JSON response.");
  }
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Search the configured registry for packages matching `text` via the
 * standard `-/v1/search` endpoint. Caps `size`, validates the response, and
 * maps `objects[].package` → name/version/description.
 */
export async function searchPackages({
  registry,
  text,
  size = MAX_SEARCH_SIZE,
  now = Date.now(),
  timeoutMs,
}: {
  registry: RegistryRequestConfig;
  text: string;
  size?: number;
  /** Injectable clock for deterministic cache tests. */
  now?: number;
  /** Override the request timeout (tests). Defaults to ~5s. */
  timeoutMs?: number;
}): Promise<PackageSearchResult[]> {
  const cappedSize = Math.min(Math.max(1, Math.trunc(size)), MAX_SEARCH_SIZE);
  const base = trimTrailingSlash(registry.registryUrl);
  // `-/v1/search` is relevance/token-ranked by the registry. The endpoint's
  // `popularity` / `quality` / `maintenance` scoring-weight params are
  // intentionally NOT applied: empirically they have no effect on the public
  // npm registry (identical result sets), and the genuinely popular package
  // for a short partial query (e.g. "lod") isn't even in the returned set, so
  // no weighting could surface it. Adding them would be misleading dead config.
  const url = `${base}/-/v1/search?text=${encodeURIComponent(text)}&size=${cappedSize}`;

  const cacheKey = `${base}\u0000${text}\u0000${cappedSize}`;
  const cached = searchCache.get(cacheKey, now);
  if (cached) return cached;

  const raw = await fetchJson({
    url,
    authToken: registry.authToken,
    timeoutMs,
  });
  const parsed = SearchResponseSchema.parse(raw);
  // One entry the output schema refuses must not fail the whole search.
  const items = parsed.objects.flatMap((o) => {
    const hit = PackageSearchHitSchema.safeParse(o.package);
    return hit.success ? [hit.data] : [];
  });
  searchCache.set(cacheKey, items, now);
  return items;
}

/**
 * Fetch the packument for `name` and return its versions newest-first plus
 * dist-tags. Scoped names resolve against their scoped registry. Tolerates
 * odd-but-present version strings: an unparseable version sorts last rather
 * than discarding the whole response.
 */
export async function getPackageVersions({
  registry,
  name,
  now = Date.now(),
}: {
  registry: RegistryRequestConfig;
  name: string;
  /** Injectable clock for deterministic cache tests. */
  now?: number;
}): Promise<{ versions: string[]; distTags?: Record<string, string> }> {
  const target = registryForName({ name, registry });
  const registryUrl = trimTrailingSlash(target.registryUrl);
  const url = `${registryUrl}/${encodePackageName(name)}`;

  const cacheKey = `${registryUrl}\u0000${name}`;
  const cached = versionsCache.get(cacheKey, now);
  if (cached) return cached;

  const raw = await fetchJson({ url, authToken: target.authToken });
  const parsed = PackumentSchema.parse(raw);
  const versions = Object.keys(parsed.versions).toSorted(compareVersionsDesc);
  const distTags = parsed["dist-tags"];
  const result = {
    versions,
    distTags: Object.keys(distTags).length > 0 ? distTags : undefined,
  };
  versionsCache.set(cacheKey, result, now);
  return result;
}

// ─── Tolerant semver-descending comparator ───────────────────────────────────

interface ParsedVersion {
  parts: number[];
  /** A version with a prerelease (`1.0.0-rc.1`) sorts below its release. */
  hasPre: boolean;
  pre: string;
}

/**
 * Parse `major.minor.patch[-pre][+build]` leniently. Returns undefined for a
 * string we can't read as a version (it then sorts last, but is NOT dropped).
 */
function parseVersion(value: string): ParsedVersion | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-.]+))?(?:\+[0-9A-Za-z-.]+)?$/.exec(
    value,
  );
  if (!match) return undefined;
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    hasPre: match[4] !== undefined,
    pre: match[4] ?? "",
  };
}

/** Sort comparator: newest (highest) version first; unparseable versions last. */
function compareVersionsDesc(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa && !pb) return a < b ? 1 : a > b ? -1 : 0;
  if (!pa) return 1;
  if (!pb) return -1;
  for (let i = 0; i < 3; i++) {
    if (pa.parts[i] !== pb.parts[i]) return pb.parts[i] - pa.parts[i];
  }
  // Equal core: a release outranks a prerelease.
  if (pa.hasPre !== pb.hasPre) return pa.hasPre ? 1 : -1;
  if (pa.pre !== pb.pre) return pa.pre < pb.pre ? 1 : -1;
  return 0;
}
