import { z } from "zod";
import { field, registryMetaDtoSchema } from "@checkstack/common";

/**
 * What a queue backend declares about itself (mirrors `QueueCapabilities` in
 * `@checkstack/queue-api`). The settings page decides what to warn about from
 * these flags, never from a backend's id.
 */
export const QueueCapabilitiesSchema = z.object({
  distributed: z
    .boolean()
    .describe("Jobs are shared by every replica. False means one instance only."),
  persistent: z.boolean().describe("Pending jobs survive a restart."),
  recurring: z.boolean().describe("Interval and cron schedules are honored."),
  delay: z.boolean().describe("A start delay holds a job back."),
  priority: z.boolean().describe("Job priority orders processing."),
});

export type QueueCapabilitiesDto = z.infer<typeof QueueCapabilitiesSchema>;

/**
 * DTO for queue plugin information: the shared registry metadata (label,
 * description, icon, ...) with the backend's declared capabilities.
 */
export const QueuePluginDtoSchema = registryMetaDtoSchema
  .omit({ capabilities: true })
  .extend({
    capabilities: QueueCapabilitiesSchema,
    /** The backend a fresh install starts on. */
    isDefault: z.boolean(),
    configVersion: z.number(),
    configSchema: z.record(z.string(), z.unknown()),
  });

export type QueuePluginDto = z.infer<typeof QueuePluginDtoSchema>;

/**
 * Where the active backend stands: `unavailable` when its plugin is not
 * installed (uninstalled), with the reason shown to the operator.
 */
export const QueueBackendStatusSchema = z.enum(["active", "unavailable"]);

/**
 * DTO for current queue configuration
 */
export const QueueConfigurationDtoSchema = z.object({
  pluginId: z.string(),
  config: z.record(z.string(), z.unknown()),
  status: QueueBackendStatusSchema,
  unavailableReason: z.string().optional(),
  /** What saving could not hand over from the previous backend. */
  warnings: z.array(z.string()).optional(),
  /**
   * The secrets of `config` that hold a stored value, as dotted paths. `config`
   * itself never contains them; saving with one left blank keeps it.
   */
  storedSecretFields: z.array(z.string()),
});

export type QueueConfigurationDto = z.infer<typeof QueueConfigurationDtoSchema>;

/**
 * Input of `testConnection`: a candidate backend and config, tested without
 * saving it.
 */
export const TestQueueConnectionInputSchema = z.object({
  pluginId: z
    .string()
    .min(1)
    .max(200)
    .describe("ID of the queue plugin to test, from queue.getPlugins."),
  config: z
    .record(z.string(), z.unknown())
    .describe("Candidate configuration, shaped by the plugin's config schema."),
});

/**
 * Schema for updating queue configuration
 */
export const UpdateQueueConfigurationSchema = z.object({
  pluginId: z
    .string()
    .min(1)
    .max(200)
    .describe("ID of the queue plugin to use, from queue.getPlugins."),
  config: z
    .record(z.string(), z.unknown())
    .describe("Plugin-specific configuration, shaped by the plugin's config schema."),
});

export type UpdateQueueConfiguration = z.infer<
  typeof UpdateQueueConfigurationSchema
>;

/**
 * Scope of a stats response: `"instance"` if the figures reflect just the
 * local process (in-memory backends), `"cluster"` if they're shared across
 * the deployment (Redis-backed backends).
 */
export const StatsScopeSchema = z.enum(["instance", "cluster"]);

/**
 * Queue statistics DTO. The `scope` field exists so the UI can warn users
 * when in-memory backends are running with horizontal scaling.
 */
export const QueueStatsDtoSchema = z.object({
  pending: z
    .number()
    .int()
    .nonnegative()
    .describe("Jobs that could run now but have not started, per consumer group."),
  delayed: z
    .number()
    .int()
    .nonnegative()
    .describe("Jobs that are not due yet: start delays, retries, the next run of schedules."),
  processing: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  scope: StatsScopeSchema,
  skipped: z
    .array(
      z.object({
        label: z.string().describe("What the job does, in plain words."),
        queue: z.string(),
        consumerGroup: z.string(),
        count: z.number().int().positive(),
        oldestDueAt: z.coerce.date(),
        lastSkippedAt: z.coerce.date(),
      }),
    )
    .describe(
      "Jobs that were not run in the last seven days because they had waited too long to be useful, per consumer.",
    ),
});

export type QueueStatsDto = z.infer<typeof QueueStatsDtoSchema>;

export const JobStateSchema = z.enum([
  "scheduled",
  "pending",
  "waiting",
  "active",
  "delayed",
  "completed",
  "failed",
]);
export type JobStateDto = z.infer<typeof JobStateSchema>;

export const JobSummaryDtoSchema = z.object({
  id: z.string(),
  label: z.string().describe("What the job does, in plain words."),
  name: z.string().optional().describe("The name of the queue the job is on."),
  consumerGroup: z
    .string()
    .optional()
    .describe("The consumer group this entry is about: a job has one per group."),
  state: JobStateSchema,
  enqueuedAt: z.coerce.date(),
  startedAt: z.coerce.date().optional(),
  finishedAt: z.coerce.date().optional(),
  attempts: z.number().int().nonnegative(),
  failedReason: z.string().optional(),
  nextRunAt: z.coerce.date().optional(),
  recurring: z.boolean().optional(),
});

export type JobSummaryDto = z.infer<typeof JobSummaryDtoSchema>;

export const ListJobsInputSchema = z.object({
  state: JobStateSchema.describe(
    "Only list jobs in this state. `scheduled` lists the recurring jobs with their next run; `pending` lists one-off jobs that have not started.",
  ),
  offset: z
    .number()
    .int()
    .nonnegative()
    .max(1_000_000)
    .default(0)
    .describe("Number of jobs to skip."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50)
    .describe("Maximum number of jobs to return."),
});

export const ListJobsResultSchema = z.object({
  items: z.array(JobSummaryDtoSchema),
  total: z.number().int().nonnegative().nullable(),
  hasMore: z.boolean(),
});

/**
 * Lag severity levels
 */
export const LagSeveritySchema = z.enum(["none", "warning", "critical"]);
export type LagSeverity = z.infer<typeof LagSeveritySchema>;

/**
 * Queue lag thresholds configuration
 */
export const QueueLagThresholdsSchema = z.object({
  warningThreshold: field
    .number({
      label: "Warn at",
      description: "Opens a problem when this many jobs wait.",
      unit: "waiting jobs",
      integer: true,
      min: 1,
      max: 10_000_000,
    })
    .default(100),
  criticalThreshold: field
    .number({
      label: "Critical at",
      description: "Makes that problem critical when this many jobs wait.",
      unit: "waiting jobs",
      integer: true,
      min: 1,
      max: 10_000_000,
    })
    .default(500),
});

export type QueueLagThresholds = z.infer<typeof QueueLagThresholdsSchema>;

/**
 * Queue lag status response
 */
export const QueueLagStatusSchema = z.object({
  pending: z.number().int().nonnegative(),
  severity: LagSeveritySchema,
  thresholds: QueueLagThresholdsSchema,
});
