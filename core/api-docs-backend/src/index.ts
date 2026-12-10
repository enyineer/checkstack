import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute, flattenAccessRules } from "@checkstack/common";
import {
  apiDocsCapabilities,
  apiDocsContract,
  pluginMetadata,
  apiDocsAccess,
} from "@checkstack/api-docs-common";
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
    env.registerAccessRules(flattenAccessRules(apiDocsAccess));
    env.registerCapabilities(Object.values(apiDocsCapabilities));

    const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
    for (const section of buildApiDocsGuidance()) {
      guidance.contribute(section, pluginMetadata);
    }

    env.registerInit({
      deps: {
        rpc: coreServices.rpc,
        contractRegistry: coreServices.contractRegistry,
      },
      init: async ({ rpc, contractRegistry }) => {
        const service = createApiDocsService({
          registry: contractRegistry,
          getBaseUrl: () => process.env.BASE_URL || "http://localhost:3000",
          keyPageUrl: KEY_PAGE_PATH,
        });
        rpc.registerRouter(createApiDocsRouter({ service }), apiDocsContract);
      },
    });
  },
});
