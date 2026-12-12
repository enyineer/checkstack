import { settingsRouteMap } from "@checkstack/common";
import { scriptPackagesSettingsPage } from "./settings";

/**
 * Route definitions for the script-packages plugin (Settings > Platform >
 * Script packages), derived from the settings page descriptor. The sandbox
 * policy is the page's second section and keeps its own static route
 * (`sandbox`), which outranks the `:section` route.
 */
export const scriptPackagesRoutes = settingsRouteMap(
  scriptPackagesSettingsPage,
);
