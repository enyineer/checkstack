import { settingsRouteMap } from "@checkstack/common";
import { findabilitySettingsPage } from "./settings";

/**
 * Navigation routes: Settings > Platform > Search and navigation statistics, the admin opt-in and
 * report for on-instance findability telemetry. Sections are
 * `/settings/findability/<section>`. Derived from the settings page descriptor.
 *
 * @public Another plugin links to the page with it.
 */
export const navigationRoutes = settingsRouteMap(findabilitySettingsPage);
