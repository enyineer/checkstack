import { z } from "zod";

/**
 * What one finish ping told us, as the collector reads it and the endpoint row
 * stores it. A `fail` ping is an OBSERVATION (a metric rules can read), never a
 * transport error: the job reported, so the probe completed.
 */
export const pushObservationSchema = z.object({
  status: z.enum(["ok", "fail"]),
  /** Exit code of the job, when it reported one. */
  exitCode: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  /** How long the job ran, in ms (reported, or measured from the start ping). */
  durationMs: z.number().int().min(0).max(30 * 24 * 3600 * 1000).optional(),
  /** Free-text message the job sent. */
  message: z.string().max(2000).optional(),
  /** A small JSON document the job sent, as JSON text (for JSONPath rules). */
  payload: z.string().max(16_384).optional(),
  /** When the ping arrived (ISO-8601 UTC). */
  receivedAt: z.string().max(40),
  /** Seconds since the previous finish ping, when there was one. */
  sincePreviousPingSeconds: z.number().min(0).optional(),
});

export type PushObservation = z.infer<typeof pushObservationSchema>;
