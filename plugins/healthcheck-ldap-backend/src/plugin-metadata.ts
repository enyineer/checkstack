import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the ldap health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-ldap",
  title: "LDAP health check",
});
