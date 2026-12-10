import { settingsRouteMap } from "@checkstack/common";
import { announcementSettingsPage } from "./settings";

/**
 * Route definitions for the announcement plugin (Settings > Organization),
 * derived from its settings page descriptor.
 */
export const announcementRoutes = settingsRouteMap(announcementSettingsPage);
