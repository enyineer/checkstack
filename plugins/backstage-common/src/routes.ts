import { settingsRouteMap } from "@checkstack/common";

import {
  backstageLinksSettingsPage,
  backstageSetupSettingsPage,
} from "./settings";

/** Routes for the Backstage links settings page (`/settings/backstage-links`). */
export const backstageRoutes = settingsRouteMap(backstageLinksSettingsPage);

/** Routes for the Backstage setup settings page (`/settings/backstage-setup`). */
export const backstageSetupRoutes = settingsRouteMap(backstageSetupSettingsPage);
