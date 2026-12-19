import type { CacheCapabilitiesDto } from "@checkstack/cache-common";

/** The warning the cache settings show for a backend. */
export interface CacheBackendWarning {
  title: string;
  description: string;
}

/**
 * What the settings page warns about for the selected cache backend. It reads
 * the backend's DECLARED capabilities and never its id: a backend that is not
 * distributed keeps one copy per instance, whatever it is called.
 */
export function cacheBackendWarning({
  capabilities,
}: {
  capabilities: CacheCapabilitiesDto | undefined;
}): CacheBackendWarning | undefined {
  if (!capabilities || capabilities.distributed) return undefined;
  return {
    title: "Per-instance cache: single instance only",
    description:
      "This cache is per instance: each instance keeps its own copy, so it is only safe for " +
      "development and single-instance deployments. If you run more than one instance, platform " +
      "caches that sit on the hot path - system health status and the authenticated read path " +
      "(user roles, role access rules, anonymous access) - can go stale on other instances until " +
      "their short TTL expires, because a change on one instance cannot evict another instance's " +
      "copy. For any horizontally-scaled deployment, select a distributed backend such as Redis " +
      "so every instance shares one coherent cache.",
  };
}
