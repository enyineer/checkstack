import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  apiDocsRoutes,
  apiDocsSettingsPage,
  pluginMetadata,
  apiDocsAccess,
} from "@checkstack/api-docs-common";
import { FileCode2 } from "lucide-react";


const loadApiDocsPage = () =>
  import("./ApiDocsPage").then((m) => ({ default: m.ApiDocsPage }));

export const apiDocsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: apiDocsRoutes.routes.docs,
      load: loadApiDocsPage,
      accessRule: apiDocsAccess.view,
      nav: {
        icon: FileCode2,
      },
    },
    {
      route: apiDocsRoutes.routes.section,
      load: loadApiDocsPage,
      accessRule: apiDocsAccess.view,
    },
  ],
  settings: {
    pages: [{ descriptor: apiDocsSettingsPage, sectionLayout: "tabs" }],
  },
});

export default apiDocsPlugin;
