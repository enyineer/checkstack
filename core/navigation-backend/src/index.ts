import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { triageScopeExtensionPoint } from "@checkstack/triage-backend";
import {
  findabilitySettings,
  findabilitySettingsPage,
  navigationCapabilities,
  navigationContract,
  pluginMetadata } from "@checkstack/navigation-common";
import * as schema from "./schema";
import { createNavigationRouter } from "./router";
import { createDbNavigationStore } from "./store";
import { buildNavigationGuidance } from "./ai/guidance";
import { findabilitySweepJob } from "./jobs";
import { createStarredTriageScope } from "./triage-scope";
import { createDbFindabilityStore } from "./findability/store";
import {
  createConfigFindabilitySettingsStore,
  createFindabilityService,
} from "./findability/service";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Findability telemetry settings and report (admins only by default).
    env.registerCapabilities(Object.values(navigationCapabilities));

    env.registerInit({
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        settings: coreServices.settings,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({
        database,
        rpc,
        logger,
        settings,
        resourceResolverRegistry,
      }) => {
        // How agents should use the user's Starred / Recent items.
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildNavigationGuidance()) {
          aiGuidance.contribute(section);
        }

        const findability = createFindabilityService({
          store: createDbFindabilityStore({ db: database }),
          settings: createConfigFindabilitySettingsStore({ settings }),
        });
        const router = createNavigationRouter({
          store: createDbNavigationStore({ db: database }),
          findability,
          resourceResolvers: resourceResolverRegistry,
          logger,
        });
        // The get / update procedures of the findability settings are served
        // by the platform; a saved change prunes to the new retention at once.
        env.registerSettings(findabilitySettings, {
          onChange: ({ value }) => findability.applySettings({ settings: value }),
        });
        rpc.registerRouter(router, navigationContract);

        // Settings > Platform > Findability (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({
          settings: { pages: [findabilitySettingsPage] },
        });

        // Home's "Starred" scope (PLAN.md M8): the sidebar stars ARE the
        // scope. Triage defines the extension point; navigation contributes,
        // so triage imports no navigation package.
        env
          .getExtensionPoint(triageScopeExtensionPoint)
          .registerScope(
            createStarredTriageScope({
              store: createDbNavigationStore({ db: database }),
            }),
          );

        // Delete findability counters older than the retention window.
        env.registerJob({
          ...findabilitySweepJob,
          run: async ({ logger: jobLogger }) => {
            const deleted = await findability.sweep();
            if (deleted > 0) {
              jobLogger.debug(
                `Pruned ${deleted} findability counter row(s) past retention.`,
              );
            }
          },
        });
      },
      afterPluginsReady: async ({ database, logger }) => {
        const store = createDbNavigationStore({ db: database });

        // Remove a deleted user's starred/recent items and preferences.
        // (Findability counters carry no user id, so there is nothing to
        // remove there.)
        env.onUserDeleted(
          async ({ userId }) => {
            logger.debug(`Cleaning up navigation state for deleted user: ${userId}`);
            await store.deleteUser({ userId });
          },
        );
      },
    });
  },
});
