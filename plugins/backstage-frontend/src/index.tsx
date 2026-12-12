import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  backstageLinksSettingsPage,
  backstageSetupSettingsPage,
  pluginMetadata,
} from "@checkstack/backstage-common";

const loadLinksPage = () =>
  import("./pages/BackstageLinksPage").then((m) => ({
    default: m.BackstageLinksPage,
  }));

const loadSetupPage = () =>
  import("./pages/BackstageSetupPage").then((m) => ({
    default: m.BackstageSetupPage,
  }));

/**
 * The Backstage glue frontend: the link review (Settings > Organization >
 * Backstage links), where a system manager sees the components claiming their
 * systems, the suggestions, and the rejected list, and the admin setup page
 * (import preview, team sync, identity matching).
 */
export const backstagePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: backstageLinksSettingsPage,
        sectionLayout: "stack",
        load: loadLinksPage,
      },
      {
        descriptor: backstageSetupSettingsPage,
        sectionLayout: "stack",
        load: loadSetupPage,
      },
    ],
  },
});

export default backstagePlugin;
