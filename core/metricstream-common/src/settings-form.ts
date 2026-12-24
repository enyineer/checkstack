import { z } from "zod";
import { defineForm, field } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  STREAM_DETAILS_SECTION,
  STREAM_ENVIRONMENT_FIELD_UI,
  streamDetailsShape,
} from "@checkstack/telemetry-common";
import { MetricStreamConfigSchema, type MetricStreamConfig } from "./schemas";

/** The config fields the metric stream settings form edits (all of them). */
export const METRIC_STREAM_SETTINGS_CONFIG_KEYS = [
  "seriesCap",
  "softDatapointsPerMinute",
  "maxDatapointsPerRequest",
  "minuteRetentionHours",
  "hourlyRetentionDays",
] as const satisfies readonly (keyof MetricStreamConfig)[];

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

/** The details of a new metric stream (name, description, environment). */
export const metricStreamCreateForm = defineForm(z.object(detailsShape), {
  sections: [STREAM_DETAILS_SECTION],
});

/**
 * The metric stream settings form: details plus the cardinality, rate and
 * retention policy, from the same `MetricStreamConfigSchema` the API validates.
 */
export const metricStreamSettingsForm = defineForm(
  z.object({ ...detailsShape, ...MetricStreamConfigSchema.shape }),
  {
    sections: [
      STREAM_DETAILS_SECTION,
      {
        id: "caps",
        title: "Limits",
        description: "They protect the storage when a sender suddenly sends far too much.",
      },
      { id: "retention", title: "How long to keep it" },
    ],
  },
);
