import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Outbound proxy access rules. One rule gates the proxy settings. It is global
 * (platform admins, who hold every rule) and never team-scoped: the setting is
 * instance-wide and belongs to no resource.
 */
export const outboundProxyAccess = {
  settings: defineAccessRule(pluginMetadata, {
    resource: "settings",
    level: "manage",
    description:
      "Configure the outbound proxy for calls to the public internet (update checks and usage reports)",
  }),
};

/** The qualified id of the manage rule, as it appears in `user.accessRules`. */
export const OUTBOUND_PROXY_MANAGE_RULE_ID = `${pluginMetadata.pluginId}.${outboundProxyAccess.settings.id}`;
