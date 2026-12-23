import { defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Trace streams: a team-scopable resource.
 *
 * - `read`: view a stream's metadata, traces, spans, service/operation stats
 *   and events. Not a default rule - trace content can be sensitive (URLs,
 *   attributes), so streams are opt-in per team grant or global rule.
 * - `manage`: create/update/delete streams, link them to systems, and edit
 *   sampling/retention/caps config. Ingest tokens live on telemetry sources.
 */
export const tracestreamResource = defineResource({
  plugin: pluginMetadata,
  id: "stream",
  label: "Trace stream",
  labelPlural: "Trace streams",
  levels: {
    read: {
      description: "Read trace streams, traces, spans, service stats and events",
    },
    manage: {
      description:
        "Manage trace streams, their system links and sampling/retention/caps settings",
    },
  },
});

/** Rules by level, for `proc({ access: [...] })`. */
export const tracestreamAccess = tracestreamResource.rules;

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const tracestreamResourceTypes = {
  stream: tracestreamResource.type,
};
