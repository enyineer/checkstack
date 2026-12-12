import { createFrontendPlugin } from "@checkstack/frontend-api";
import { backstageLinksSettingsPage, pluginMetadata } from "@checkstack/backstage-common";

const loadLinksPage = () =>
  import("./pages/BackstageLinksPage").then((m) => ({
    default: m.BackstageLinksPage,
  }));

/**
 * The Backstage glue frontend: the link review (Settings > Organization >
 * Backstage links), where a system manager sees the components claiming their
 * systems, the suggestions, and the ignored list.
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
    ],
  },
});

export default backstagePlugin;
