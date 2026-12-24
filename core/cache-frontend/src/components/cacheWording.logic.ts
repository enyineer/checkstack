import type { CacheCapabilitiesDto, CacheRuntimeStats } from "@checkstack/cache-common";
import { countLabel } from "@checkstack/common";

/** Shown instead of the name of a cache whose plugin is gone. */
export const MISSING_CACHE = "a cache that is not installed";

/** The one box above the cache page, or `undefined` when nothing needs saying. */
export interface CacheNotice {
  tone: "warning" | "danger";
  title: string;
  description: string;
  /** The technical reason, shown on request. */
  details?: string;
}

/**
 * The one box of the cache section. A missing cache outranks everything; else
 * it says that every server has its own cache. It reads the DECLARED
 * capabilities and never the id, so it holds for any cache plugin.
 */
export function cacheNotice({
  capabilities,
  unavailableReason,
}: {
  capabilities: CacheCapabilitiesDto | undefined;
  unavailableReason: string | undefined;
}): CacheNotice | undefined {
  if (unavailableReason !== undefined) {
    return {
      tone: "danger",
      title: "The cache is not working",
      description:
        "Checkstack still runs, but slower. Install the plugin of the chosen cache again, or choose another cache below.",
      details: unavailableReason,
    };
  }
  if (!capabilities || capabilities.distributed) return undefined;
  return {
    tone: "warning",
    title: "Each server has its own cache",
    description:
      "With one server this is fine. If you run several, one of them can show old data for a while, and the numbers on this page come from only one of them. Choose a cache that all servers share, such as Redis.",
  };
}

/** The state of the cache in one line: "Working, 1,234 entries". */
export function cacheStateText({
  stats,
}: {
  stats: Pick<CacheRuntimeStats, "keyCount"> | undefined;
}): string {
  if (stats === undefined || stats.keyCount === null) return "Working";
  return `Working, ${countLabel({ count: stats.keyCount, singular: "entry", plural: "entries" })}`;
}

/** What happens to the cached data on save: always the same, whatever changed. */
export const CACHE_SWITCH_NOTE =
  "When you save, the cache starts empty and fills again by itself. Nothing you set up or recorded is lost, but pages can be slower for a few minutes.";
