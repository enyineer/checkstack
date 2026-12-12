import { z } from "zod";
import { ReleaseLineSchema } from "./release";

/** Whether a check ran cleanly (`ok`) or failed (`error`). */
export const UpdateOutcomeSchema = z.enum(["ok", "error"]);
export type UpdateOutcome = z.infer<typeof UpdateOutcomeSchema>;

/**
 * The last update check result, as stored and shown. `latestVersion` and
 * `url` are the newest release on the chosen line (null when there is none);
 * `reason` is a short machine-readable note when `outcome` is `error`.
 */
export const UpdateCheckResultSchema = z.object({
  checkedAt: z.string().datetime(),
  outcome: UpdateOutcomeSchema,
  latestVersion: z.string().nullable(),
  updateAvailable: z.boolean(),
  url: z.string().nullable(),
  reason: z.string().nullable(),
});
export type UpdateCheckResult = z.infer<typeof UpdateCheckResultSchema>;

/** Where the effective setting comes from. */
export const UpdatesSourceSchema = z.enum(["admin", "environment"]);
export type UpdatesSource = z.infer<typeof UpdatesSourceSchema>;

/**
 * The update check status: the running version, the chosen release line,
 * whether the check is on and where that is decided, and the last result.
 */
export const UpdatesStatusSchema = z.object({
  runningVersion: z.string(),
  releaseLine: ReleaseLineSchema,
  enabled: z.boolean(),
  source: UpdatesSourceSchema,
  lastCheck: UpdateCheckResultSchema.nullable(),
});
export type UpdatesStatus = z.infer<typeof UpdatesStatusSchema>;
