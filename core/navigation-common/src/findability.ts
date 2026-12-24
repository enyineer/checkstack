import { z } from "zod";
import { field } from "@checkstack/common";

/**
 * Findability telemetry (PLAN.md M4 / M22): aggregate, on-instance counters
 * that show whether people find their way around the app. Off by default; an
 * admin opts in under Settings > Platform > Search and navigation statistics.
 *
 * Only COUNTERS are ever stored, per UTC day and per (metric, route, bucket).
 * No user id, session id, timestamp of an individual action, raw URL or raw
 * search text is stored. Search terms are stored only in a normalized form and
 * only when the admin turns `recordSearchTerms` on.
 */

/**
 * The counters the client reports.
 *
 * - `page_view`: arrived at `routeId`.
 * - `search_navigate`: a command palette result was chosen and the app then
 *   navigated to `routeId` (the destination).
 * - `search_abandoned`: the palette closed without a choice although it showed
 *   results (`routeId` = where the search started).
 * - `search_zero_results`: the palette closed on a query with no results.
 * - `dead_end_not_found`: "Route not found" (or a page's not-found state) was
 *   shown; `bucket` is a coarse path pattern when no route matched.
 * - `dead_end_bounce`: the user went BACK within a few seconds of arriving.
 * - `dead_end_empty`: the page showed an empty state and the user left within
 *   a few seconds.
 * - `reach_from_start` / `reach_from_home`: the first arrival at `routeId`
 *   since the app was opened / since the user was last on Home; `totalMs` is
 *   the summed time it took.
 */
export const FINDABILITY_METRICS = [
  "page_view",
  "search_navigate",
  "search_abandoned",
  "search_zero_results",
  "dead_end_not_found",
  "dead_end_bounce",
  "dead_end_empty",
  "reach_from_start",
  "reach_from_home",
] as const;

export const FindabilityMetricSchema = z.enum(FINDABILITY_METRICS);
export type FindabilityMetric = z.infer<typeof FindabilityMetricSchema>;

/** Metrics whose `bucket` may carry a normalized search term. */
export const SEARCH_TERM_METRICS: ReadonlySet<FindabilityMetric> = new Set([
  "search_navigate",
  "search_abandoned",
  "search_zero_results",
]);

/** Metrics whose `totalMs` is meaningful (all others are stored as 0). */
export const TIMED_METRICS: ReadonlySet<FindabilityMetric> = new Set([
  "reach_from_start",
  "reach_from_home",
]);

/** A route id (`<pluginId>.<route>`), `home`, or empty when none matched. */
const ROUTE_ID_REGEX = /^[A-Za-z0-9._:-]*$/;

/** Longest time-to-reach the client reports; slower arrivals are dropped. */
export const MAX_REACH_MS = 30 * 60 * 1000;

/** Most counters one ingest call may carry (the client batches below this). */
export const MAX_COUNTERS_PER_BATCH = 200;

/** Largest count a single counter may add in one call. */
export const MAX_COUNT_PER_COUNTER = 1000;

/** Longest stored bucket (search term or path pattern). */
export const MAX_BUCKET_LENGTH = 48;

export const FindabilityCounterSchema = z.object({
  metric: FindabilityMetricSchema,
  routeId: z.string().max(200).regex(ROUTE_ID_REGEX),
  bucket: z.string().max(MAX_BUCKET_LENGTH),
  count: z.number().int().min(1).max(MAX_COUNT_PER_COUNTER),
  /** Summed milliseconds (time-to-reach metrics only, 0 otherwise). */
  totalMs: z
    .number()
    .int()
    .min(0)
    .max(MAX_REACH_MS * MAX_COUNT_PER_COUNTER),
});
export type FindabilityCounter = z.infer<typeof FindabilityCounterSchema>;

export const RecordFindabilityInputSchema = z.object({
  counters: z.array(FindabilityCounterSchema).max(MAX_COUNTERS_PER_BATCH),
});

/** Default and bounds of the retention window, in days. */
export const FINDABILITY_RETENTION_DEFAULT_DAYS = 90;
export const FINDABILITY_RETENTION_MIN_DAYS = 7;
export const FINDABILITY_RETENTION_MAX_DAYS = 365;

/**
 * The findability settings, rendered by the Settings > Platform > Search and navigation statistics
 * form (`SettingsForm`) and validated by `setFindabilitySettings` from this
 * one schema.
 */
export const FindabilitySettingsSchema = z.object({
  /** Collect at all. Off by default; while off the app sends nothing. */
  enabled: field.boolean({
    label: "Count how people find pages",
    description: "Off by default. While off, browsers send nothing.",
  }),
  /**
   * Store normalized palette search terms (lowercased, numbers masked,
   * truncated) with the search counters. Off by default: without it, search
   * counters are kept per route only.
   */
  recordSearchTerms: field.boolean({
    label: "Keep search words",
    description:
      "Words are lowercased, numbers are hidden and long words are cut. Off: searches are only counted per page.",
  }),
  /** Days of daily counters kept; older days are deleted hourly. */
  retentionDays: field.duration({
    label: "Keep counts for",
    description: "Older counts are deleted.",
    storedAs: "d",
    integer: true,
    presets: ["7d", "30d", "90d", "180d", "365d"],
    min: `${FINDABILITY_RETENTION_MIN_DAYS}d`,
    max: `${FINDABILITY_RETENTION_MAX_DAYS}d`,
  }),
});
export type FindabilitySettings = z.infer<typeof FindabilitySettingsSchema>;

export const DEFAULT_FINDABILITY_SETTINGS: FindabilitySettings = {
  enabled: false,
  recordSearchTerms: false,
  retentionDays: FINDABILITY_RETENTION_DEFAULT_DAYS,
};

/** What every signed-in client needs to know: collect or not. */
export const FindabilityStatusSchema = FindabilitySettingsSchema.pick({
  enabled: true,
  recordSearchTerms: true,
});
export type FindabilityStatus = z.infer<typeof FindabilityStatusSchema>;

export const FindabilityReportInputSchema = z.object({
  /** Look-back window in days (capped by the retention window). */
  days: z
    .number()
    .int()
    .min(1)
    .max(FINDABILITY_RETENTION_MAX_DAYS)
    .default(30)
    .describe("How many days back the report covers."),
});

const RouteCountSchema = z.object({ routeId: z.string(), count: z.number() });

export const FindabilityReportSchema = z.object({
  enabled: z.boolean(),
  /** First UTC day (YYYY-MM-DD) the report covers. */
  since: z.string(),
  totals: z.object({
    pageViews: z.number(),
    searchNavigations: z.number(),
    searchesAbandoned: z.number(),
    searchesWithoutResults: z.number(),
    deadEnds: z.number(),
  }),
  /** Routes (or not-found path patterns) with the most dead ends. */
  deadEnds: z.array(
    z.object({
      routeId: z.string(),
      /** Coarse path pattern for a not-found with no matching route. */
      pathPattern: z.string(),
      notFound: z.number(),
      bounces: z.number(),
      emptyStateExits: z.number(),
      total: z.number(),
      pageViews: z.number(),
    }),
  ),
  /** Routes that take the longest to reach, slowest first. */
  slowestToReach: z.array(
    z.object({
      routeId: z.string(),
      avgMsFromStart: z.number().nullable(),
      samplesFromStart: z.number(),
      avgMsFromHome: z.number().nullable(),
      samplesFromHome: z.number(),
    }),
  ),
  /** Where palette searches led, most frequent first. */
  searchDestinations: z.array(RouteCountSchema),
  /**
   * Searches that led nowhere, grouped by normalized term (empty when terms
   * are not recorded), most frequent first.
   */
  searchesLedNowhere: z.array(
    z.object({
      term: z.string(),
      withoutResults: z.number(),
      abandoned: z.number(),
    }),
  ),
});
export type FindabilityReport = z.infer<typeof FindabilityReportSchema>;

/**
 * Normalize a palette query for aggregate storage: lowercased, whitespace
 * collapsed, digit runs and long hex/uuid-like tokens masked (so ids, IPs and
 * ticket numbers collapse into one bucket), truncated. Pure.
 */
export function normalizeSearchTerm({ query }: { query: string }): string {
  const collapsed = query.toLowerCase().replaceAll(/\s+/g, " ").trim();
  const masked = collapsed
    .split(" ")
    .map((word) =>
      /^[0-9a-f-]{8,}$/.test(word) && /\d/.test(word) ? "#" : word,
    )
    .join(" ")
    .replaceAll(/\d+/g, "#");
  return masked.slice(0, MAX_BUCKET_LENGTH).trim();
}

/**
 * Coarse pattern for a path no route matched: its first segment (lowercased,
 * restricted to `[a-z0-9_-]`, truncated) and `/*` when deeper segments exist.
 * Ids and query strings never reach storage. Pure.
 */
export function notFoundPathPattern({ pathname }: { pathname: string }): string {
  const segments = pathname.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) return "/";
  const head = segments[0]
    .toLowerCase()
    .replaceAll(/[^a-z0-9_-]/g, "")
    .slice(0, 32);
  return `/${head}${segments.length > 1 ? "/*" : ""}`;
}
