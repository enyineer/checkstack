import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  apiDocsSettingsPage,
  pluginMetadata,
} from "@checkstack/api-docs-common";

const loadApiDocsPage = () =>
  import("./ApiDocsPage").then((m) => ({ default: m.ApiDocsPage }));

export const apiDocsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: apiDocsSettingsPage,
        sectionLayout: "tabs",
        load: loadApiDocsPage,
      },
    ],
  },
});

export default apiDocsPlugin;
