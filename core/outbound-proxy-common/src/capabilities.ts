import { defineCapabilities } from "@checkstack/common";
import { outboundProxyAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the outbound proxy. The setting is instance-wide and belongs
 * to no resource, so the decision is an `admin` capability (never team-scoped).
 */
export const outboundProxyCapabilities = defineCapabilities(pluginMetadata, {
  manage: {
    title: "Manage the outbound proxy",
    description:
      "Configure the outbound proxy for calls to the public internet (update checks and usage reports).",
    level: "admin",
    rules: [outboundProxyAccess.settings],
  },
});
