import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  apiDocsRoutes,
  pluginMetadata,
  apiDocsAccess,
} from "@checkstack/api-docs-common";
import { FileCode2 } from "lucide-react";

/** @deprecated Import `apiDocsRoutes` from `@checkstack/api-docs-common`. */
export { apiDocsRoutes } from "@checkstack/api-docs-common";

export const apiDocsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: apiDocsRoutes.routes.docs,
      load: () =>
        import("./ApiDocsPage").then((m) => ({ default: m.ApiDocsPage })),
      accessRule: apiDocsAccess.view,
      nav: {
        icon: FileCode2,
      },
    },
  ],
});

export default apiDocsPlugin;
