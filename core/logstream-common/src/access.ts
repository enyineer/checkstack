import { defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Log streams: a team-scopable resource.
 *
 * - `read`: view a stream's metadata, events, patterns and aggregates. Not a
 *   default/public rule - log content can be sensitive, so streams are opt-in
 *   per team grant or global rule.
 * - `operate`: mute or unmute a log pattern (reversible, alert-only).
 * - `manage`: create/update/delete streams, define and hide patterns, link
 *   streams to systems, and edit sampling/retention config. Ingest tokens live
 *   on telemetry sources.
 */
export const logstreamResource = defineResource({
  plugin: pluginMetadata,
  id: "stream",
  label: "Log stream",
  labelPlural: "Log streams",
  levels: {
    read: {
      description: "See log streams with their lines, patterns and events",
    },
    operate: {
      description:
        "Mute or unmute a log pattern so its lines stop counting toward alerts",
    },
    manage: {
      description:
        "Create, change and delete log streams, with their patterns, linked systems and limits",
    },
  },
});

/** Rules by level, for `proc({ access: [...] })`. */
export const logstreamAccess = logstreamResource.rules;

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const logstreamResourceTypes = {
  stream: logstreamResource.type,
};
