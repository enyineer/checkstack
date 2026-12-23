import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  backstageLegacyRedirects,
  backstageSettingsPage,
  pluginMetadata,
} from "@checkstack/backstage-common";

const loadPage = () =>
  import("./pages/BackstagePage").then((m) => ({ default: m.BackstagePage }));

/**
 * The Backstage glue frontend: Settings > Organization > Backstage with two
 * tabs. Setup is the admin surface (import preview, team sync, identity
 * matching); Links is the link review, where a system manager sees the
 * components claiming their systems, the suggestions and the rejected list.
 */
export const backstagePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  redirects: [...backstageLegacyRedirects],
  settings: {
    pages: [
      {
        descriptor: backstageSettingsPage,
        sectionLayout: "tabs",
        load: loadPage,
        sectionLoads: { setup: loadPage, links: loadPage },
      },
    ],
  },
});

export default backstagePlugin;
