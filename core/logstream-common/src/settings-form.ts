import { z } from "zod";
import { defineForm, field } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  STREAM_DETAILS_SECTION,
  STREAM_ENVIRONMENT_FIELD_UI,
  streamDetailsShape,
} from "@checkstack/telemetry-common";
import { LogStreamConfigSchema, type LogStreamConfig } from "./schemas";

/**
 * The config fields the log stream settings form edits. Severity rules and
 * trace extraction have their own editors on the stream page.
 */
export const LOG_STREAM_SETTINGS_CONFIG_KEYS = [
  "infoSampleRate",
  "maxRawPerMinute",
  "maxLineBytes",
  "softRateLimitPerMinute",
  "patternMiningScope",
  "rawRetentionDays",
  "minuteRetentionHours",
  "hourlyRetentionDays",
] as const satisfies readonly (keyof LogStreamConfig)[];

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

/** The details of a new log stream (name, description, environment). */
export const logStreamCreateForm = defineForm(z.object(detailsShape), {
  sections: [STREAM_DETAILS_SECTION],
});

/**
 * The log stream settings form: details plus the storage policy, from the
 * same `LogStreamConfigSchema` the API validates (its field hints are the
 * labels, units and bounds people and agents see).
 */
export const logStreamSettingsForm = defineForm(
  z.object({
    ...detailsShape,
    ...LogStreamConfigSchema.pick({
      infoSampleRate: true,
      maxRawPerMinute: true,
      maxLineBytes: true,
      softRateLimitPerMinute: true,
      patternMiningScope: true,
      rawRetentionDays: true,
      minuteRetentionHours: true,
      hourlyRetentionDays: true,
    }).shape,
  }),
  {
    sections: [
      STREAM_DETAILS_SECTION,
      {
        id: "sampling",
        title: "Sampling and caps",
        description:
          "Aggregates always carry full volume. These settings govern how many raw lines are stored.",
      },
      {
        id: "pattern-mining",
        title: "Pattern mining",
        description:
          "Which part of each log body is grouped into message patterns. The full body is always stored.",
      },
      { id: "retention", title: "Retention" },
    ],
  },
);
