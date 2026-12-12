import { settingsRouteMap } from "@checkstack/common";
import { satelliteSettingsPage } from "./settings";

/**
 * Route definitions for the satellite plugin (Settings > Platform), derived
 * from its settings page descriptor: `list` is `/settings/satellites`.
 */
export const satelliteRoutes = settingsRouteMap(satelliteSettingsPage);
