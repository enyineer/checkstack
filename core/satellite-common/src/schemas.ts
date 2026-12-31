import { requiredMessage } from "@checkstack/common";
import { z } from "zod";
import { HEARTBEAT_INTERVAL_MS } from "./constants";

// =============================================================================
// SATELLITE ENTITY SCHEMAS
// =============================================================================

/**
 * Satellite status derived from lastHeartbeatAt vs OFFLINE_THRESHOLD_MS.
 */
export const SatelliteStatusSchema = z.enum(["online", "offline"]);

export type SatelliteStatus = z.infer<typeof SatelliteStatusSchema>;

/**
 * Whether one strategy can run on a satellite, as that satellite reports it
 * (the strategy's own `readiness()`, evaluated on the satellite host). Reported
 * for the strategies that declare a readiness only; absent means "no
 * declaration" (the strategy needs nothing the host may lack).
 */
export const SatelliteStrategyReadinessSchema = z.discriminatedUnion("ready", [
  z.object({ ready: z.literal(true), label: z.string().max(200).optional() }),
  z.object({
    ready: z.literal(false),
    /** The strategy's own words, for logs and the failed run. Not for a list of locations: see `readinessText`. */
    reason: z.string().max(1000),
    /**
     * Why, as a code: the thing in `needs` is not there (`missing`), it is there
     * but cannot run safely (`unsafe`), or the question itself failed (`failed`).
     * Optional on the wire ONLY because stored rows from older agents lack it.
     */
    code: z.enum(["missing", "unsafe", "failed"]).optional(),
    /** What the strategy needs, as a noun without an article: "browser". */
    needs: z.string().max(100).optional(),
    /**
     * The strategy's display name ("Browser"), so a UI never shows its raw id.
     * Optional on the wire ONLY because stored rows from older agents lack it;
     * every current agent sends it and the UI says "Unknown check type" without.
     */
    label: z.string().max(200).optional(),
  }),
]);

export type SatelliteStrategyReadiness = z.infer<
  typeof SatelliteStrategyReadinessSchema
>;

/**
 * Why a location cannot run a check type, with the location named: "EU West
 * has no browser installed." The location reports a code, never a sentence: its
 * own words ("here", "this server") are wrong on somebody else's screen.
 */
export function readinessText({
  location,
  verdict,
}: {
  /** How the reader knows it: "EU West", "The Checkstack server". */
  location: string;
  verdict: { code?: "missing" | "unsafe" | "failed"; needs?: string };
}): string {
  const { code, needs } = verdict;
  if (code === "missing" && needs) return `${location} has no ${needs} installed.`;
  if (code === "unsafe" && needs) return `${location} cannot run a ${needs} safely yet.`;
  return `${location} cannot run this type of check yet.`;
}

/**
 * Per-strategy readiness keyed by qualified strategy id
 * (`healthcheck-browser.browser`). Separate from `capabilities` on purpose:
 * advertising a capability switches the satellite's telemetry client on, a
 * readiness report must not.
 */
export const SatelliteStrategyReadinessMapSchema = z
  .record(z.string().max(200), SatelliteStrategyReadinessSchema)
  .refine((map) => Object.keys(map).length <= 500, {
    message: "A satellite can report at most 500 check types",
  });

export type SatelliteStrategyReadinessMap = z.infer<
  typeof SatelliteStrategyReadinessMapSchema
>;

/**
 * Full satellite record as stored in the database.
 * tokenHash is intentionally excluded from the schema —
 * it should never leave the backend.
 */
export const SatelliteSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  region: z.string(),
  tags: z.record(z.string(), z.string()),
  /**
   * Capabilities the satellite last advertised (e.g. "telemetry", "scrape").
   * Defaults to an empty array for a satellite that never advertised any, so
   * older records / version-skewed agents surface as "no capabilities".
   */
  capabilities: z.array(z.string()).default([]),
  /**
   * What each strategy that declares a readiness reported on the last
   * connect/heartbeat (see {@link SatelliteStrategyReadinessMapSchema}). Empty
   * for a satellite that never reported (an older agent): "unknown", not
   * "ready".
   */
  strategyReadiness: SatelliteStrategyReadinessMapSchema.default({}),
  lastHeartbeatAt: z.date().optional(),
  /**
   * This satellite's own offline tolerance, in milliseconds. Absent means the
   * platform default ({@link OFFLINE_THRESHOLD_MS}) applies.
   */
  offlineThresholdMs: z.number().int().positive().optional(),
  version: z.string().optional(),
  createdAt: z.date(),
});

export type Satellite = z.infer<typeof SatelliteSchema>;

/**
 * Satellite with computed online/offline status.
 * Used in API responses — the status is derived from lastHeartbeatAt.
 */
export const SatelliteWithStatusSchema = SatelliteSchema.extend({
  status: SatelliteStatusSchema,
});

export type SatelliteWithStatus = z.infer<typeof SatelliteWithStatusSchema>;

/**
 * A satellite's offline tolerance, in milliseconds.
 *
 * Bounded on BOTH ends deliberately. Below one heartbeat interval a satellite
 * would be reported offline between two perfectly healthy heartbeats, which is
 * a permanent false alarm rather than a tight setting; above 24 hours the
 * satellite has effectively opted out of liveness reporting altogether.
 */
export const OfflineThresholdMsSchema = z
  .number()
  .int()
  .min(HEARTBEAT_INTERVAL_MS, "Must be at least one heartbeat interval")
  .max(24 * 60 * 60 * 1000, "Enter 24 hours or less.");

/**
 * Input schema for creating a new satellite.
 */
/** Free-form satellite labels: at most 50 entries, keys and values up to 200 chars. */
export const SatelliteTagsSchema = z
  .record(z.string().max(200), z.string().max(200))
  .refine((tags) => Object.keys(tags).length <= 50, {
    message: "Use at most 50 tags.",
  })
  .describe("Free-form labels (key to value), e.g. { zone: 'a' }.");

export const SatelliteNameSchema = z
  .string()
  .min(1, requiredMessage({ field: "name" }))
  .max(200)
  .describe("Display name of the satellite.");

export const SatelliteRegionSchema = z
  .string()
  .min(1, requiredMessage({ field: "region" }))
  .max(200)
  .describe("Region or location the satellite probes from, e.g. eu-west-1.");

export const CreateSatelliteSchema = z.object({
  name: SatelliteNameSchema,
  region: SatelliteRegionSchema,
  tags: SatelliteTagsSchema.default({}),
  offlineThresholdMs: OfflineThresholdMsSchema.optional().describe(
    "How long without a heartbeat before the satellite counts as offline (milliseconds).",
  ),
});
