import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  satelliteSettingsPage,
} from "@checkstack/satellite-common";
import { satelliteOfflineEvidence } from "./problem-evidence";
import { satelliteStoryLinkResolver } from "./story-links";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // `satellite.manage` opens the page (create, edit, replace token, delete).
  // Read access stays on the `listSatellites` / `getSatellite` procedures
  // other surfaces use.
  settings: {
    pages: [
      {
        descriptor: satelliteSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/SatelliteListPage").then((m) => ({
            default: m.SatelliteListPage,
          })),
      },
    ],
  },
  extensions: [satelliteOfflineEvidence, satelliteStoryLinkResolver],
});
