import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Auth Credential backend.
 * This is the single source of truth for the plugin ID.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "auth-credential",
  title: "Email and password sign-in",
});
