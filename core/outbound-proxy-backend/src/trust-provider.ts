import { type OutboundTrustProvider } from "@checkstack/backend-api/host";
import type { CacheManager } from "@checkstack/cache-api";
import { createCachedScope, type CachedScope } from "@checkstack/cache-utils";
import type { Logger } from "@checkstack/backend-api";
import type { ConfigLoader } from "./network-config";

const TRUST_KEY = "trusted-ca";
/** A safety net only: a change invalidates the shared key at once. */
const TRUST_TTL_MS = 15_000;

/**
 * The trust provider the platform's outbound code asks per request.
 *
 * The extra certificates are PUBLIC data (no secrets), so they may sit in the
 * platform's shared cache: with a distributed cache backend an invalidation
 * is one `delete` every pod sees. The source of truth stays the settings row.
 */
export function createTrustProvider({
  loadConfig,
  cacheManager,
  logger,
}: {
  loadConfig: ConfigLoader;
  cacheManager: CacheManager;
  logger: Logger;
}): {
  provider: OutboundTrustProvider;
  invalidate: () => Promise<void>;
  scope: CachedScope;
} {
  const scope = createCachedScope({
    cacheManager,
    pluginId: "outbound-proxy",
    defaultTtlMs: TRUST_TTL_MS,
    onError: ({ op, error }) => {
      logger.warn(`outbound-proxy cache ${op} failed: ${String(error)}`);
    },
  });
  return {
    scope,
    provider: () =>
      scope.wrap({
        key: TRUST_KEY,
        loader: async () => {
          const config = await loadConfig();
          return config.trustedPem;
        },
      }),
    invalidate: async () => {
      await scope.invalidate({ key: TRUST_KEY });
    },
  };
}
