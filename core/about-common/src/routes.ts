import { settingsRouteMap } from "@checkstack/common";
import { aboutSettingsPage } from "./settings";

/**
 * Route definitions for the about plugin, derived from its settings page
 * descriptor: `page` is `/settings/about`, `section` one tab of it.
 */
export const aboutRoutes = settingsRouteMap(aboutSettingsPage);
