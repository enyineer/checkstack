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
      "Each instance keeps its own copy of the cache. That is fine for development or one instance. " +
      "With several instances, one can show stale health status or access until its entries expire. " +
      "Choose a shared backend such as Redis for production.",
  };
}
