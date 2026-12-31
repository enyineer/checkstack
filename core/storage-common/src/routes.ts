import { settingsRouteMap } from "@checkstack/common";
import { storageSettingsPage } from "./settings";

/**
 * Route definitions of the storage plugin, derived from its settings page
 * (Settings > Platform > Storage). Storage has no feature page of its own.
 */
export const storageRoutes = settingsRouteMap(storageSettingsPage);
