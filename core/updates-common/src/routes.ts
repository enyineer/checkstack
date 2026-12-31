import { settingsSectionRouteMap } from "@checkstack/common";
import { updatesSettingsSection } from "./settings";

/**
 * Updates routes: the Updates tab of Settings > About this installation, where
 * a platform admin turns the update check on or off. Derived from the section
 * contribution, so the path and its old addresses are declared once.
 */
export const updatesRoutes = settingsSectionRouteMap(updatesSettingsSection);
