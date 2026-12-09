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
      // The page is a read surface (list and status): `satellite.read` opens it
      // (`listSatellites` / `getSatellite` are read-gated). Create, edit,
      // reset-token and delete are gated on manage inside the page.
      accessRule: satelliteAccess.satellite.read,
      nav: { icon: Satellite },
    },
  ],
  settings: {
    pages: [{ descriptor: satelliteSettingsPage, sectionLayout: "stack" }],
  },
  apis: [],
  extensions: [],
});
