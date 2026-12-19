import { createFrontendPlugin } from "@checkstack/frontend-api";
import { embedSettingsPage, pluginMetadata } from "@checkstack/embed-common";

const loadEmbedsPage = () =>
  import("./pages/EmbedsSettingsPage").then((m) => ({
    default: m.EmbedsSettingsPage,
  }));

/**
 * The embed platform's frontend: the Embeds settings page (Settings >
 * Organization), which toggles each host surface and its widgets. The backend
 * serves the page's data through the `embed` contract.
 */
export const embedPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: embedSettingsPage,
        sectionLayout: "stack",
        load: loadEmbedsPage,
      },
    ],
  },
});

export default embedPlugin;
