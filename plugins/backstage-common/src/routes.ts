import { settingsRouteMap } from "@checkstack/common";

import { backstageLinksSettingsPage } from "./settings";

/** Routes for the Backstage links settings page (`/settings/backstage-links`). */
export const backstageRoutes = settingsRouteMap(backstageLinksSettingsPage);
