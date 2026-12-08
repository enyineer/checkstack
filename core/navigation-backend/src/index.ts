import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { authHooks } from "@checkstack/auth-backend";
import { triageScopeExtensionPoint } from "@checkstack/triage-backend";
import {
  navigationContract,
  pluginMetadata,
} from "@checkstack/navigation-common";
import * as schema from "./schema";
import { createNavigationRouter } from "./router";
import { createDbNavigationStore } from "./store";
import { buildNavigationGuidance } from "./ai/guidance";
import { createStarredTriageScope } from "./triage-scope";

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

        // Home's "Starred" scope (PLAN.md M8): the sidebar stars ARE the
        // scope. Triage defines the extension point; navigation contributes,
        // so triage imports no navigation package.
        env
          .getExtensionPoint(triageScopeExtensionPoint)
          .registerScope(
            createStarredTriageScope({
              store: createDbNavigationStore({ db: database }),
            }),
            pluginMetadata,
          );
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
