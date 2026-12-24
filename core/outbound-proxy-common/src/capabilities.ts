import { defineCapabilities } from "@checkstack/common";
import { outboundProxyAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of outbound network access. The setting is instance-wide and belongs
 * to no resource, so the decision is an `admin` capability (never team-scoped).
 */
export const outboundProxyCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    manage: {
      title: "Manage outbound network access",
      description:
        "Set the proxy, the trusted certificates and the download mirrors Checkstack uses to reach the internet.",
      level: "admin",
      rules: [outboundProxyAccess.settings],
    },
  },
});
