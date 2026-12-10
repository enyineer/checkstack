import {
  createBackendPlugin,
  coreServices,
} from "@checkstack/backend-api";
import {
  pluginMetadata,
  tipsAppearanceSection,
  tipsContract,
  tipsTourContribution,
} from "@checkstack/tips-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { AuthApi, authTourContribution } from "@checkstack/auth-common";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { createTipsRouter } from "./router";
import { authHooks } from "@checkstack/auth-backend";
import { tourChapterExtensionPoint } from "./extension-points";
import { createTourRegistry } from "./tour-registry";
import { buildTourGuidance } from "./ai/guidance";
import { deleteForUser } from "./tour-store";

export { tourChapterExtensionPoint } from "./extension-points";
export type { TourChapterExtensionPoint } from "./extension-points";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Chapters are contributed by the plugins that own the features, during
    // their own register(); the registry is static code-built config.
    const tourRegistry = createTourRegistry();
    env.registerExtensionPoint(tourChapterExtensionPoint, () => ({
      registerChapters: (contribution) => tourRegistry.register(contribution),
    }));
    // The auth chapter ("Teams and access") is registered here, not by
    // auth-backend: tips-backend already depends on auth-backend (the
    // userDeleted hook), so the reverse edge would be a package cycle.
    tourRegistry.register(authTourContribution);
    // The platform-owned "First steps" chapter; feature plugins add its steps.
    tourRegistry.register(tipsTourContribution);

    env.registerInit({
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        rpcClientAsUser: coreServices.rpcClientAsUser,
      },
      init: async ({ database, rpc, rpcClientAsUser }) => {
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildTourGuidance()) {
          aiGuidance.contribute(section);
        }

        const router = createTipsRouter(database, {
          registry: tourRegistry,
          // Team access is asked of auth AS the user, so a team-scoped manager
          // sees what the real UI gates show them (same plan as the browser).
          teamFetchersFor: async ({ userId }) => {
            const userClient = await rpcClientAsUser(userId);
            const auth = userClient.forPlugin(AuthApi);
            return {
              canCreate: async (input) => {
                const verdict = await auth.canCreate(input);
                return verdict.allowed;
              },
              accessibleTypes: async (input) => {
                const result = await auth.myAccessibleTypes(input);
                return result.types;
              },
            };
          },
        });
        rpc.registerRouter(router, tipsContract);
        // Settings > Appearance > Tips: palette + command.findSettings.
        env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({
          settings: { sections: [tipsAppearanceSection] },
        });
      },
      afterPluginsReady: async ({ database, logger, onHook }) => {
        // Clean up dismissal records when a user is deleted, so a recycled
        // user_id never inherits another user's dismissed tips.
        onHook(
          authHooks.userDeleted,
          async ({ userId }) => {
            logger.debug(
              `Cleaning up tip dismissals for deleted user: ${userId}`,
            );
            await database
              .delete(schema.userTipDismissal)
              .where(eq(schema.userTipDismissal.userId, userId));
            await deleteForUser({ db: database, userId });
            logger.debug(`Cleaned up tip dismissals for user: ${userId}`);
          },
          { mode: "work-queue", workerGroup: "user-cleanup" },
        );

        logger.debug("✅ Tips Backend afterPluginsReady complete.");
      },
    });
  },
});
