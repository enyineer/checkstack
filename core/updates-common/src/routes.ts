import { settingsRouteMap } from "@checkstack/common";
import { updatesSettingsPage } from "./settings";

/**
 * Updates routes: Settings > Platform > Updates, where a platform admin turns
 * the update check on or off and configures the outbound proxy. Derived from
 * the settings page descriptor.
 */
export const updatesRoutes = settingsRouteMap(updatesSettingsPage);
