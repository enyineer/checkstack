import { z } from "zod";
import { defineForm, field } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  STREAM_DETAILS_SECTION,
  STREAM_ENVIRONMENT_FIELD_UI,
  streamDetailsShape,
} from "@checkstack/telemetry-common";
import { TraceStreamConfigSchema, type TraceStreamConfig } from "./schemas";

/** The config fields the trace stream settings form edits (all of them). */
export const TRACE_STREAM_SETTINGS_CONFIG_KEYS = [
  "sampling",
  "completionGraceSeconds",
  "serviceCap",
  "operationCapPerService",
  "maxSpansPerTrace",
  "maxSpanBytes",
  "softRateLimitPerMinute",
  "retainedTraceRetentionDays",
  "summaryRetentionDays",
  "minuteRetentionHours",
  "hourlyRetentionDays",
  "hotRetentionHours",
] as const satisfies readonly (keyof TraceStreamConfig)[];

const detailsShape = {
  ...streamDetailsShape(),
  environmentId: field
    .resource({
      ...STREAM_ENVIRONMENT_FIELD_UI,
      type: catalogResourceTypes.environment,
      action: "read",
    })
    .optional(),
};

/** The details of a new trace stream (name, description, environment). */
export const traceStreamCreateForm = defineForm(z.object(detailsShape), {
  sections: [STREAM_DETAILS_SECTION],
});

/**
 * The trace stream settings form: details plus the sampling, cardinality and
 * tiered retention policy, from the same `TraceStreamConfigSchema` the API
 * validates.
 */
export const traceStreamSettingsForm = defineForm(
  z.object({ ...detailsShape, ...TraceStreamConfigSchema.shape }),
  {
    sections: [
      STREAM_DETAILS_SECTION,
      {
        id: "sampling",
        title: "What to keep",
        description:
          "Every trace keeps a summary. Choose which ones also keep all their steps.",
      },
      { id: "caps", title: "Limits" },
      {
        id: "retention",
        title: "How long to keep it",
      },
    ],
  },
);
