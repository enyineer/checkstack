import { apiDocsSettingsPage } from "@checkstack/api-docs-common";
import { pluginManagerSettingsPage } from "@checkstack/pluginmanager-common";
import { registerSettings } from "./settings-registry";

/**
 * Settings pages of host-owned core features that have no backend plugin of
 * their own (api-docs, the plugin manager: both served by the core backend).
 * Nobody else can register their descriptors, so command-backend does it at
 * init, keeping the palette and `findSettings` in step with the settings UI.
 */
export function registerHostSettingsPages(): void {
  registerSettings({
    pluginId: apiDocsSettingsPage.pluginId,
    pages: [apiDocsSettingsPage],
  });
  registerSettings({
    pluginId: pluginManagerSettingsPage.pluginId,
    pages: [pluginManagerSettingsPage],
  });
}
