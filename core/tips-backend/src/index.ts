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
import { aiTourContribution } from "@checkstack/ai-common";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { createTipsRouter } from "./router";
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
      register: (contribution) => tourRegistry.register(contribution),
    }));
    // The auth chapter ("Teams and access") is registered here, not by
    // auth-backend: tips-backend already depends on auth-backend (the
    // userDeleted hook), so the reverse edge would be a package cycle.
    tourRegistry.register(authTourContribution);
    // The assistant chapter: ai-backend cannot import tips-backend (tips-backend
    // already depends on ai-backend for its guidance), so it is registered here.
    tourRegistry.register(aiTourContribution);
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
          aiGuidance.register(section);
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
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { sections: [tipsAppearanceSection] },
        });
      },
      afterPluginsReady: async ({ database, logger }) => {
        // Clean up dismissal records when a user is deleted, so a recycled
        // user_id never inherits another user's dismissed tips.
        env.onUserDeleted(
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
        );

        logger.debug("✅ Tips Backend afterPluginsReady complete.");
      },
    });
  },
});
