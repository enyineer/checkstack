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
  lastCheck: UpdateCheckResultSchema.nullable().describe(
    "The last check that succeeded; updateAvailable is judged against the running version.",
  ),
  lastError: UpdateCheckResultSchema.nullable().describe(
    "The last check, when it failed after the last successful one; otherwise null.",
  ),
});
export type UpdatesStatus = z.infer<typeof UpdatesStatusSchema>;

/** One thing an upgrade changed for this instance. */
export const UpgradeNoticeEntrySchema = z.object({
  id: z.string(),
  kind: z
    .enum(["changed", "action"])
    .describe("changed: nothing to do. action: a person has to change something, usually in another system."),
  title: z.string(),
  body: z.string(),
  link: z.object({ label: z.string(), href: z.string() }).nullable(),
});
export type UpgradeNoticeEntry = z.infer<typeof UpgradeNoticeEntrySchema>;

/** The last upgrade of this instance and what it changed. */
export const UpgradeSummarySchema = z.object({
  upgrade: z
    .object({
      from: z
        .string()
        .nullable()
        .describe("The release before the upgrade; null when it kept no record (0.x and the 1.0 candidates)."),
      to: z.string(),
      upgradedAt: z.string().datetime().nullable(),
    })
    .nullable()
    .describe("null on an instance that was never upgraded."),
  entries: z.array(UpgradeNoticeEntrySchema),
});
export type UpgradeSummary = z.infer<typeof UpgradeSummarySchema>;
