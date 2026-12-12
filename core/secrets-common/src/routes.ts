import { settingsRouteMap } from "@checkstack/common";
import { secretsSettingsPage } from "./settings";

/**
 * Route definitions for the secrets plugin (Settings > Organization), derived
 * from its settings page descriptor: `home` is `/settings/secrets`, `detail`
 * one secret (`/settings/secrets/:name`).
 */
export const secretsRoutes = settingsRouteMap(secretsSettingsPage);
