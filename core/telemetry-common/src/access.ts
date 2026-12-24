import { defineAccessRule, defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Telemetry sources: a team-scopable resource.
 *
 * - `read`: view source instances (name, type, bindings, non-secret config)
 *   and the source-type catalog. NOT a default rule - source configs reveal
 *   infrastructure endpoints, so sources are opt-in per team grant or global
 *   rule.
 * - `operate`: test a source's connection (a saved source or a candidate
 *   config) without saving anything.
 * - `manage`: create/update/delete source instances and their stream bindings.
 *   Binding a source to a stream ADDITIONALLY requires manage on that stream,
 *   enforced via the owning sink's `assertBindable`.
 */
export const telemetrySourceResource = defineResource({
  plugin: pluginMetadata,
  id: "source",
  label: "Telemetry source",
  labelPlural: "Telemetry sources",
  levels: {
    read: {
      description: "See telemetry sources and the kinds of sources you can add",
    },
    operate: {
      description:
        "Test a telemetry source's connection without saving anything",
    },
    manage: {
      description:
        "Create, change and delete telemetry sources and choose the streams they send to (this also needs manage access to the stream)",
    },
  },
});

/**
 * `source-credential.manage`: rotate a source's ingest bearer token or webhook
 * signing secret. The new credential is shown once and grants ingest access, so
 * this is an admin permission (global, not team-scoped).
 */
export const telemetryCredentialManageRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "source-credential", label: "Telemetry source credential", labelPlural: "Telemetry source credentials",
  level: "manage",
  description:
    "Replace the tokens and webhook secrets of telemetry sources (Warning: whoever has the new one can send data)",
});

/** Rules by name, for `proc({ access: [...] })`. */
export const telemetryAccess = {
  ...telemetrySourceResource.rules,
  credential: {
    manage: telemetryCredentialManageRule,
  },
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const telemetryResourceTypes = {
  source: telemetrySourceResource.type,
};
