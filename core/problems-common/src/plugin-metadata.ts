import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Problems plugin.
 * Exported from the common package so both backend and frontend can
 * reference it.
 */
export const pluginMetadata = definePluginMetadata({
  // The id lives here, once: `plugin-pack` writes it into the packed
  // package.json, and `checkstack-scripts doctor` fails on a mismatch.
  pluginId: "problems",
  // The name people see (sentence case). Capability groups, the role matrix and
  // AI output read it; `checkstack-scripts doctor` fails without it.
  title: "Problems",
});
