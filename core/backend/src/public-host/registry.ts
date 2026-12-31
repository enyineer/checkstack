import {
  createOwnedRegistry,
  type ExtensionPointFactory,
  type PublicHostMatch,
  type PublicHostResolver,
  type PublicHostResolverExtensionPoint,
} from "@checkstack/backend-api";

/**
 * Normalize a raw `Host` header to a comparable hostname: lowercased, trimmed,
 * port stripped. Returns null for empty input or an IPv6 literal (`[::1]`),
 * which is never a configured custom domain.
 */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.startsWith("[")) return null;
  const host = trimmed.split(":")[0] ?? "";
  return host.length > 0 ? host : null;
}

/**
 * The effective CLIENT host for public-surface routing, honoring the edge's
 * forwarding headers. An edge proxy that terminates TLS commonly rewrites the
 * upstream `Host` header to the internal service address and puts the ORIGINAL
 * browser host in `X-Forwarded-Host`. This resolver prefers `X-Forwarded-Host`
 * (first hop) and falls back to `Host`, so a custom domain still resolves to its
 * status page behind such a proxy.
 *
 * Only for asking ABOUT a domain. What a request may reach is decided by
 * {@link matchPublicRequest}, which does not trust one header over the other.
 *
 * `header` is the request's header getter (e.g. Hono's `c.req.header`), taken as
 * a function so the resolver is pure and unit-testable without a live request.
 */
export function resolveRequestHost(
  header: (name: string) => string | null | undefined,
): string | null {
  const forwarded = header("x-forwarded-host");
  const firstHop = forwarded?.split(",")[0]?.trim();
  return normalizeHost(firstHop || header("host"));
}

/** More hops than any real proxy chain; each unknown host costs a lookup. */
const MAX_REQUEST_HOSTS = 5;

/**
 * Every host a request names: the raw `Host` and each hop of
 * `X-Forwarded-Host`, which a visitor can send too when the edge passes it on.
 * The last hop comes first: a proxy appends, so the first ones are the visitor's.
 */
function requestHosts(
  header: (name: string) => string | null | undefined,
): { raw: string; host: string }[] {
  const hosts = new Map<string, string>();
  const forwarded = header("x-forwarded-host")?.split(",").toReversed() ?? [];
  for (const value of [header("host") ?? "", ...forwarded]) {
    const host = normalizeHost(value);
    if (host && !hosts.has(host)) hosts.set(host, value.trim());
  }
  return [...hosts]
    .slice(0, MAX_REQUEST_HOSTS)
    .map(([host, raw]) => ({ host, raw }));
}

/**
 * The public surface a request belongs to, or null for the app itself.
 *
 * The lockdown holds as soon as ANY host of the request is a public domain: an
 * edge may put that domain in `Host` or in `X-Forwarded-Host`, and the other
 * header is then the internal address or whatever the visitor sent. A visitor
 * can only lock themselves out with it, never open the app on a public domain.
 *
 * `rawHost` is the matching host as the request wrote it (with its port).
 */
export async function matchPublicRequest({
  registry,
  primaryHost,
  header,
}: {
  registry: Pick<PublicHostRegistry, "resolve">;
  primaryHost: string | null;
  header: (name: string) => string | null | undefined;
}): Promise<{ match: PublicHostMatch; rawHost: string } | null> {
  for (const { raw, host } of requestHosts(header)) {
    if (host === primaryHost) continue;
    const match = await registry.resolve(host);
    if (match) return { match, rawHost: raw };
  }
  return null;
}

interface CacheEntry {
  value: PublicHostMatch | null;
  expiresAt: number;
}

export interface PublicHostRegistryOptions {
  /** TTL for cached resolutions (BOTH hits and misses). Default 60s. */
  ttlMs?: number;
  /** Injectable clock (ms) for tests. */
  now?: () => number;
  /**
   * Max cached hosts. A flood of unique `Host` headers (the host is attacker-
   * controlled on the public surface) would otherwise grow the cache without
   * bound. On overflow the oldest entry is evicted (insertion-ordered Map).
   */
  maxEntries?: number;
}

export interface PublicHostRegistry {
  /** The extension-point factory plugins call (bound per plugin) to contribute resolvers. */
  extensionPoint: ExtensionPointFactory<PublicHostResolverExtensionPoint>;
  /**
   * Resolve a normalized host to a match, or null. Caches hits AND misses for
   * `ttlMs`, and single-flights concurrent lookups for the same host, so a flood
   * of requests on one (or an unknown) host triggers at most one resolver pass.
   */
  resolve(host: string): Promise<PublicHostMatch | null>;
  /**
   * Drop a host (or, with no arg, everything) from the cache. Reserved for a
   * future cluster-wide invalidation (an event-bus "public-host changed" signal
   * each pod subscribes to); today removal/unpublish rely on the short TTL.
   */
  invalidate(host?: string): void;
}

/**
 * The platform-owned registry of {@link PublicHostResolver}s. core/backend
 * registers this as the {@link publicHostResolverExtensionPoint} implementation
 * and consults `resolve()` from the host-routing middleware. It never imports
 * any contributing plugin — plugins push resolvers in via `registerResolver`.
 */
export function createPublicHostRegistry(
  options: PublicHostRegistryOptions = {},
): PublicHostRegistry {
  const ttlMs = options.ttlMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  const maxEntries = options.maxEntries ?? 10_000;
  const cache = new Map<string, CacheEntry>();
  // A resolver has no id of its own: an owned list, so an uninstalled plugin's
  // resolver stops matching hosts. The cache is derived state: drop it when a
  // resolver leaves, or a removed plugin's hosts would keep resolving for a TTL.
  const resolvers = createOwnedRegistry<PublicHostResolver>({
    name: "core.publicHost",
    idMode: "prefix",
    onRemoved: () => cache.clear(),
  });
  const inflight = new Map<string, Promise<PublicHostMatch | null>>();

  async function resolveUncached(
    host: string,
  ): Promise<PublicHostMatch | null> {
    for (const entry of resolvers.entries()) {
      try {
        const match = await entry.definition.resolve({ host });
        // The owner is the plugin that registered the resolver, never a
        // value the resolver supplies.
        if (match) return { ...match, pluginId: entry.ownerPluginId };
      } catch {
        // A failing resolver must not break host routing for other surfaces;
        // skip it and try the next one. (Treated as "no match" for this host.)
      }
    }
    return null;
  }

  return {
    extensionPoint: ({ plugin }) => ({
      register: (resolver) => {
        resolvers.register({ owner: plugin, definition: resolver });
        // A new resolver can claim hosts that were cached as misses.
        cache.clear();
      },
    }),
    async resolve(host) {
      const cached = cache.get(host);
      if (cached && cached.expiresAt > now()) return cached.value;
      const existing = inflight.get(host);
      if (existing) return existing;
      const pending = resolveUncached(host)
        .then((value) => {
          // Bound memory: evict the oldest entry before inserting a new host.
          if (!cache.has(host) && cache.size >= maxEntries) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          cache.set(host, { value, expiresAt: now() + ttlMs });
          return value;
        })
        .finally(() => {
          inflight.delete(host);
        });
      inflight.set(host, pending);
      return pending;
    },
    invalidate(host) {
      if (host === undefined) cache.clear();
      else cache.delete(host);
    },
  };
}
