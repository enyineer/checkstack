import { settingsRouteMap } from "@checkstack/common";
import { usageReportingSettingsPage } from "./settings";

/**
 * Usage reporting routes: Settings > Platform > Usage reporting, where a
 * platform admin chooses what this instance reports and previews the payload.
 * Derived from the settings page descriptor.
 */
export const usageReportingRoutes = settingsRouteMap(
  usageReportingSettingsPage,
);
