import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  satelliteRoutes,
  pluginMetadata,
  satelliteAccess,
  satelliteSettingsPage,
} from "@checkstack/satellite-common";
import { Satellite } from "lucide-react";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: satelliteRoutes.routes.list,
      load: () =>
        import("./pages/SatelliteListPage").then((m) => ({
          default: m.SatelliteListPage,
        })),
      // Settings show only what you can change: `satellite.manage` opens the
      // page (create, edit, reset token, delete). Read access stays on the
      // `listSatellites` / `getSatellite` procedures other surfaces use.
      accessRule: satelliteAccess.satellite.manage,
      nav: { icon: Satellite },
    },
  ],
  settings: {
    pages: [{ descriptor: satelliteSettingsPage, sectionLayout: "stack" }],
  },
  apis: [],
  extensions: [],
});
