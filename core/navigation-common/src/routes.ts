import { settingsRouteMap } from "@checkstack/common";
import { findabilitySettingsPage } from "./settings";

/**
 * Navigation routes: Settings > Platform > Findability, the admin opt-in and
 * report for on-instance findability telemetry. Sections are
 * `/settings/findability/<section>`. Derived from the settings page descriptor.
 */
export const navigationRoutes = settingsRouteMap(findabilitySettingsPage);
