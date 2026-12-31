import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the on-call plugin: schedules, rotations, overrides and
 * escalation policies. Exported from the common package so both backend and
 * frontend can reference it.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "oncall",
  title: "On-call",
});
