import { z } from "zod";
import {
  ErrorFingerprintSchema,
  NavSourceSchema,
  ReportLevelSchema,
  RouteIdSchema,
  PLUGIN_ID_PATTERN,
  UsageReportingLevelSchema,
  UsageReportSchema,
  AnyUsageReportSchema,
} from "./report";

/** Who decided the level: a platform admin, or the environment (read-only). */
export const UsageReportingSourceSchema = z.enum(["admin", "environment"]);
export type UsageReportingSource = z.infer<typeof UsageReportingSourceSchema>;

export const UsageReportCategoryDtoSchema = z.object({
  id: ReportLevelSchema,
  level: ReportLevelSchema,
  title: z.string(),
  description: z.string(),
  since: z.number().int(),
});

/** `ok`, or a short machine-readable failure such as `http-503` or `timeout`. */
export const LastReportStatusSchema = z.string().max(80);

/** One plugin-contributed metric, described for the consent preview. */
export const ContributedMetricDtoSchema = z.object({
  key: z.string().describe("`<pluginId>.<name>`, the key in the report."),
  kind: z.enum(["size", "gauge", "counter"]),
  level: z
    .enum(["basic", "usage"])
    .describe("The opt-in level that sends this metric."),
  label: z.string(),
  description: z.string(),
  unit: z.string().optional(),
});
export type ContributedMetricDto = z.infer<typeof ContributedMetricDtoSchema>;

export const UsageReportingStatusSchema = z.object({
  level: UsageReportingLevelSchema.describe(
    "The effective level: what this instance reports now.",
  ),
  source: UsageReportingSourceSchema.describe(
    "`environment` when an environment variable fixes the level (read-only).",
  ),
  needsDecision: z
    .boolean()
    .describe(
      "True when a platform admin should be asked to choose. Always false for other users.",
    ),
  schemaVersion: z.number().int(),
  categories: z.array(UsageReportCategoryDtoSchema),
  contributedMetrics: z
    .array(ContributedMetricDtoSchema)
    .describe(
      "Every metric a plugin registered, with its level and description.",
    ),
  lastReportAt: z.string().datetime().nullable(),
  lastReportStatus: LastReportStatusSchema.nullable(),
});
export type UsageReportingStatus = z.infer<typeof UsageReportingStatusSchema>;

export const SetLevelInputSchema = z.object({
  level: UsageReportingLevelSchema.describe(
    "off sends nothing; basic, usage and errors are cumulative.",
  ),
});

export const PreviewReportInputSchema = z.object({
  level: ReportLevelSchema.optional().describe(
    "Preview as if this level were active (nothing is changed or sent). Omit to preview the current level.",
  ),
});

export const PreviewReportOutputSchema = z.object({
  /**
   * The report that would be sent now at the requested (or current) level, or
   * null when no level was requested and the current level is `off`.
   */
  report: UsageReportSchema.nullable(),
});

export const LastReportOutputSchema = z.object({
  /** The last report sent; may be of an older schema version after an upgrade. */
  report: AnyUsageReportSchema.nullable(),
  sentAt: z.string().datetime().nullable(),
  status: LastReportStatusSchema.nullable(),
});

/** Batch caps: a browser flushes small batches, never an unbounded array. */
export const MAX_UI_ROUTE_ENTRIES = 100;
export const MAX_UI_COUNT = 1000;
export const MAX_CLIENT_ERROR_ENTRIES = 50;

const BoundedCount = z.number().int().min(1).max(MAX_UI_COUNT);

export const RecordUiEventsInputSchema = z.object({
  routeViews: z
    .array(z.object({ routeId: RouteIdSchema, count: BoundedCount }))
    .max(MAX_UI_ROUTE_ENTRIES)
    .default([]),
  navSources: z
    .array(z.object({ source: NavSourceSchema, count: BoundedCount }))
    .max(10)
    .default([]),
  legacyRedirects: z.number().int().min(0).max(MAX_UI_COUNT).default(0),
  notFound: z.number().int().min(0).max(MAX_UI_COUNT).default(0),
});
export type RecordUiEventsInput = z.input<typeof RecordUiEventsInputSchema>;

/**
 * A browser-reported fingerprint. The shape is validated here, but the VALUES
 * are never trusted: the server reduces `errorClass` to its allowlist and
 * `pluginId` to a first-party id (else `unknown`) before storing anything.
 */
export const ClientErrorEntrySchema = ErrorFingerprintSchema.omit({
  kind: true,
  count: true,
  errorClass: true,
  pluginId: true,
}).extend({
  errorClass: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9_$.]+$/),
  pluginId: z.string().min(1).max(64).regex(PLUGIN_ID_PATTERN),
  count: BoundedCount,
});

export const RecordClientErrorsInputSchema = z.object({
  errors: z.array(ClientErrorEntrySchema).max(MAX_CLIENT_ERROR_ENTRIES),
});
export type RecordClientErrorsInput = z.input<
  typeof RecordClientErrorsInputSchema
>;

export const RecordAcceptedOutputSchema = z.object({
  accepted: z
    .boolean()
    .describe("False when the current level does not collect this data."),
});
