import { settingsRouteMap } from "@checkstack/common";
import { appearanceSettingsPage } from "./settings";

/**
 * Route definitions for the theme plugin, derived from its settings page.
 * Appearance (theme, density, reduce motion) is a personal settings page,
 * linked from the account menu.
 */
export const themeRoutes = settingsRouteMap(appearanceSettingsPage);
