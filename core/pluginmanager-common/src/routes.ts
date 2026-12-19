import { settingsRouteMap } from "@checkstack/common";
import { pluginManagerSettingsPage } from "./settings";

/**
 * Route definitions for the plugin manager (Settings > Platform > Plugins),
 * derived from its settings page descriptor: `installed` is
 * `/settings/plugins`, `install` and `events` its sub-pages.
 */
export const pluginManagerRoutes = settingsRouteMap(pluginManagerSettingsPage);
