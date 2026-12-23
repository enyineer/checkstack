import { settingsRouteMap } from "@checkstack/common";
import { secretsSettingsPage } from "./settings";

/**
 * Route definitions for the secrets plugin (Settings > Organization), derived
 * from its settings page descriptor: `home` is `/settings/secrets`, `detail`
 * one secret (`/settings/secrets/secret/:name`), `backendSetup` the storage backend
 * setup page (`/settings/secrets/backend/setup`).
 */
export const secretsRoutes = settingsRouteMap(secretsSettingsPage);
