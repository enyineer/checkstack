import { defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Metric streams: a team-scopable resource.
 *
 * - `read`: view a stream's metadata, metrics, series, buckets and events. Not a
 *   default/public rule - metric content can be sensitive, so streams are opt-in
 *   per team grant or global rule.
 * - `manage`: create/update/delete streams, link them to systems, and edit
 *   caps/retention config. Ingest tokens and scrape targets live on telemetry
 *   sources.
 */
export const metricstreamResource = defineResource({
  plugin: pluginMetadata,
  id: "stream",
  label: "Metric stream",
  labelPlural: "Metric streams",
  levels: {
    read: {
      description: "See metric streams with their metrics and events",
    },
    manage: {
      description:
        "Create, change and delete metric streams, with their linked systems and limits",
    },
  },
});

/** Rules by level, for `proc({ access: [...] })`. */
export const metricstreamAccess = metricstreamResource.rules;

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const metricstreamResourceTypes = {
  stream: metricstreamResource.type,
};
