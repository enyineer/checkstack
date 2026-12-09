import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/**
 * Bulk heartbeat (PLAN.md D11, 04 K1): a compact per-system status strip over a
 * time window, one bucket per slot, oldest first. One shared read for the
 * wall screen, the system page strip and the Systems table.
 *
 * A bucket's status is the WORST run status of any of the system's checks in
 * that bucket (`unhealthy` > `degraded` > `healthy`); a bucket with no run is
 * `no_data`. Maintenance is not known to health checks: callers overlay it
 * from the maintenance plugin.
 */

/** Most systems one call may ask for. */
export const MAX_HEARTBEAT_SYSTEMS = 200;
/** Fewest and most buckets per strip. */
export const MIN_HEARTBEAT_BUCKETS = 12;
export const MAX_HEARTBEAT_BUCKETS = 96;
/** Longest window one call may cover (31 days). */
export const MAX_HEARTBEAT_WINDOW_MS = 31 * 24 * 3_600_000;

export const HeartbeatStatusSchema = z.enum([
  "healthy",
  "degraded",
  "unhealthy",
  "no_data",
]);
export type HeartbeatStatus = z.infer<typeof HeartbeatStatusSchema>;

export const HeartbeatBucketSchema = z.object({
  /** Bucket start (ISO 8601). The bucket ends where the next one starts. */
  start: z.string(),
  status: HeartbeatStatusSchema,
});
export type HeartbeatBucket = z.infer<typeof HeartbeatBucketSchema>;

export const GetBulkSystemHeartbeatInputSchema = z
  .object({
    systemIds: z
      .array(
        ResourceIdSchema
          .describe(
            "A system UUID exactly as returned by the catalog system list, never a name.",
          ),
      )
      .max(MAX_HEARTBEAT_SYSTEMS),
    startDate: z.coerce.date().describe("Window start (ISO 8601)."),
    endDate: z.coerce.date().describe("Window end (ISO 8601); at most 31 days after startDate."),
    buckets: z
      .number()
      .int()
      .min(MIN_HEARTBEAT_BUCKETS)
      .max(MAX_HEARTBEAT_BUCKETS),
    /**
     * Only runs of this environment (plus environment-less runs). Omit or
     * `null` for every environment.
     */
    environmentId: ResourceIdSchema.nullish(),
  })
  .refine((input) => input.startDate.getTime() < input.endDate.getTime(), {
    message: "`startDate` must be before `endDate`.",
    path: ["startDate"],
  })
  .refine(
    (input) => input.endDate.getTime() - input.startDate.getTime() <= MAX_HEARTBEAT_WINDOW_MS,
    { message: "The window can cover at most 31 days.", path: ["endDate"] },
  );
export type GetBulkSystemHeartbeatInput = z.infer<
  typeof GetBulkSystemHeartbeatInputSchema
>;

export const GetBulkSystemHeartbeatOutputSchema = z.object({
  /** Per system id: exactly `buckets` buckets, oldest first. */
  heartbeats: z.record(z.string(), z.array(HeartbeatBucketSchema)),
});
export type GetBulkSystemHeartbeatOutput = z.infer<
  typeof GetBulkSystemHeartbeatOutputSchema
>;
