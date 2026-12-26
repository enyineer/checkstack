import { settingsRouteMap } from "@checkstack/common";
import { apiDocsSettingsPage } from "./settings";

/**
 * Route definitions for the api-docs plugin (Settings > Personal >
 * Developer tools), derived from its settings page descriptor. The GitOps kind
 * registry is a section of the same page with its own route
 * (`/settings/developer/kind-registry`).
 *
 * @public Another plugin links to the page with it.
 */
export const apiDocsRoutes = settingsRouteMap(apiDocsSettingsPage);
