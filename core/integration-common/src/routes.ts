import { settingsRouteMap } from "@checkstack/common";
import { integrationSettingsPage } from "./settings";

/**
 * Route definitions for the integration plugin (Settings > Organization),
 * derived from its settings page descriptor: `list` is
 * `/settings/integrations`, `connections` one provider's connections.
 */
export const integrationRoutes = settingsRouteMap(integrationSettingsPage);
