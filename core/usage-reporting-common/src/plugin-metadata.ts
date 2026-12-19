import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for usage reporting (opt-in, anonymous product usage data).
 * Not to be confused with the `telemetry-*` plugins, which are the OTel ingest
 * feature.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "usage-reporting",
  title: "Usage reporting",
});
