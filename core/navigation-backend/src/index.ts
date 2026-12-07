import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { authHooks } from "@checkstack/auth-backend";
import {
  navigationContract,
  pluginMetadata,
} from "@checkstack/navigation-common";
import * as schema from "./schema";
import { createNavigationRouter } from "./router";
import { createDbNavigationStore } from "./store";
import { buildNavigationGuidance } from "./ai/guidance";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // How agents should use the user's Starred / Recent items.
    const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
    for (const section of buildNavigationGuidance()) {
      aiGuidance.contribute(section, pluginMetadata);
    }

    env.registerInit({
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({ database, rpc, logger, resourceResolverRegistry }) => {
        const router = createNavigationRouter({
          store: createDbNavigationStore({ db: database }),
          resourceResolvers: resourceResolverRegistry,
          logger,
        });
        rpc.registerRouter(router, navigationContract);
      },
      afterPluginsReady: async ({ database, logger, onHook }) => {
        const store = createDbNavigationStore({ db: database });

        // Remove a deleted user's starred/recent items and preferences.
        onHook(
          authHooks.userDeleted,
          async ({ userId }) => {
            logger.debug(`Cleaning up navigation state for deleted user: ${userId}`);
            await store.deleteUser({ userId });
          },
          { mode: "work-queue", workerGroup: "user-cleanup" },
        );
      },
    });
  },
});
