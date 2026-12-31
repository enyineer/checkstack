import {
  createBackendPlugin,
  coreServices,
} from "@checkstack/backend-api";
import {
  appearanceSettingsPage,
  pluginMetadata,
  themeContract,
} from "@checkstack/theme-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { createThemeRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Register initialization logic with schema
    env.registerInit({
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
      },
      init: async ({ database, rpc }) => {
        // Create and register the theme router
        const router = createThemeRouter(database);
        rpc.registerRouter({ router, contract: themeContract });
        // Settings > Personal > Appearance: palette + command.findSettings.
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [appearanceSettingsPage] },
        });
      },
      afterPluginsReady: async ({ database, logger }) => {
        const db = database;

        // Subscribe to user deletion to clean up theme preferences
        env.onUserDeleted({
          handler: async ({ userId }) => {
            logger.debug(
              `Cleaning up theme preference for deleted user: ${userId}`
            );
            await db
              .delete(schema.userThemePreference)
              .where(eq(schema.userThemePreference.userId, userId));
            logger.debug(`Cleaned up theme preference for user: ${userId}`);
          },
        }
        );

        logger.debug("✅ Theme Backend afterPluginsReady complete.");
      },
    });
  },
});
