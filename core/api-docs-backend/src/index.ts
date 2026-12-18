import { hostServices } from "@checkstack/backend-api/host";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  apiDocsCapabilities,
  apiDocsContract,
  pluginMetadata } from "@checkstack/api-docs-common";
import { createApiDocsRouter, createApiDocsService } from "./router";
import { buildApiDocsGuidance } from "./guidance";

export { buildApiDocsGuidance } from "./guidance";

/** Settings page where application keys are created (an app path, never a host). */
const KEY_PAGE_PATH = resolveRoute(authRoutes.routes.accessSection, {
  section: "applications",
});

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(apiDocsCapabilities));

    env.registerInit({
      deps: {
        rpc: coreServices.rpc,
        contractRegistry: hostServices.contractRegistry,
      },
      init: async ({ rpc, contractRegistry }) => {
        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildApiDocsGuidance()) {
          guidance.register(section);
        }

        const service = createApiDocsService({
          registry: contractRegistry,
          getBaseUrl: () => process.env.BASE_URL || "http://localhost:3000",
          keyPageUrl: KEY_PAGE_PATH,
        });
        rpc.registerRouter({ router: createApiDocsRouter({ service }), contract: apiDocsContract });
      },
    });
  },
});
