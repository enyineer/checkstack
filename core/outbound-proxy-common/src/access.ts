import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Outbound network access rules. One rule gates the settings, the download tests and the offline bundle export. It is global
 * (platform admins, who hold every rule) and never team-scoped: the setting is
 * instance-wide and belongs to no resource.
 */
export const outboundProxyAccess = {
  settings: defineAccessRule({
    plugin: pluginMetadata,
    resource: "settings", label: "Outbound proxy setting", labelPlural: "Outbound proxy settings",
    level: "manage",
    description:
      "Configure outbound network access: the proxy, trusted certificates and download mirrors",
  }),
};

/** The qualified id of the manage rule, as it appears in `user.accessRules`. */
export const OUTBOUND_PROXY_MANAGE_RULE_ID = `${pluginMetadata.pluginId}.${outboundProxyAccess.settings.id}`;
