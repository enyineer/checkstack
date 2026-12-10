import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { authHooks } from "@checkstack/auth-backend";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { triageScopeExtensionPoint } from "@checkstack/triage-backend";
import { extractErrorMessage } from "@checkstack/common";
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
import { createStarredTriageScope } from "./triage-scope";
import { createDbFindabilityStore } from "./findability/store";
import {
  createConfigFindabilitySettingsStore,
  createFindabilityService,
} from "./findability/service";

/**
 * Hourly retention sweep for findability counters. A recurring queue job on a
 * work-queue consumer group: one pod runs each fire, and the DELETE is
 * idempotent anyway.
 */
const FINDABILITY_SWEEP_QUEUE = "navigation-findability-sweep";
const FINDABILITY_SWEEP_JOB_ID = "navigation-findability-sweep";
const FINDABILITY_SWEEP_WORKER_GROUP = "navigation-findability-sweep-worker";
const FINDABILITY_SWEEP_CRON = "17 * * * *";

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
        queueManager: coreServices.queueManager,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({
        database,
        rpc,
        logger,
        settings,
        queueManager,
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
        const sweepQueue = queueManager.getQueue<Record<string, never>>(
          FINDABILITY_SWEEP_QUEUE,
        );
        await sweepQueue.consume(
          async () => {
            try {
              const deleted = await findability.sweep();
              if (deleted > 0) {
                logger.debug(
                  `Pruned ${deleted} findability counter row(s) past retention.`,
                );
              }
            } catch (error) {
              logger.warn(
                `Findability retention sweep failed: ${extractErrorMessage(error)}`,
              );
            }
          },
          {
            consumerGroup: FINDABILITY_SWEEP_WORKER_GROUP,
            maxRetries: 0, // Idempotent sweep; the next tick retries anyway.
          },
        );
        await sweepQueue.scheduleRecurring(
          {},
          {
            jobId: FINDABILITY_SWEEP_JOB_ID,
            cronPattern: FINDABILITY_SWEEP_CRON,
          },
        );
      },
      afterPluginsReady: async ({ database, logger, onHook }) => {
        const store = createDbNavigationStore({ db: database });

        // Remove a deleted user's starred/recent items and preferences.
        // (Findability counters carry no user id, so there is nothing to
        // remove there.)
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
