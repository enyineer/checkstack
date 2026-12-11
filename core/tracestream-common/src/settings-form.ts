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
        title: "Sampling",
        description:
          "Tail sampling decides per complete trace whether its spans are kept. Every trace keeps a summary.",
      },
      { id: "caps", title: "Cardinality and rate" },
      {
        id: "retention",
        title: "Retention",
        description: "Retention is tiered: spans of retained traces, summaries of every trace, then aggregates.",
      },
    ],
  },
);
