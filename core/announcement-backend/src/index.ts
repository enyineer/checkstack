import { legacyApi } from "./legacy-api";
import { defineDashboardWidgetSpec } from "@checkstack/dashboards-common";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import { announcementsWidgetReader } from "./dashboard-snapshot-readers";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  pluginMetadata,
  announcementContract,
  announcementCapabilities,
  announcementAccess,
  announcementRoutes,
  announcementSettingsPage,
} from "@checkstack/announcement-common";
import { resolveRoute } from "@checkstack/common";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { createAnnouncementRouter } from "./router";
import { createAnnouncementCache} from "./cache";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend-api";
import { registerAnnouncementStatusWidgets } from "./status-page-widget";
import type { SafeDatabase } from "@checkstack/backend-api";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Register access rules
    env.registerCapabilities(Object.values(announcementCapabilities));

    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
      },
      init: async ({ database, rpc, signalService, logger, cacheManager }) => {
        // Describe this plugin's dashboard building blocks to AI agents.
        env.getExtensionPoint(dashboardBlockExtensionPoint).register({
          kind: "widget",
          ...defineDashboardWidgetSpec({
            plugin: pluginMetadata,
            // Qualified by the helper: `announcement.dashboard.cards`.
            id: "dashboard.cards",
            label: "Announcements",
            description:
              "Active announcements for the organization. Renders nothing when there are none, so it suits the top of a home dashboard.",
            defaultSize: { w: 24, h: 4 },
          }),
          // ... and let a dashboard wall link show it (server-side snapshots).
          snapshot: announcementsWidgetReader,
        });

        // Status-page "Announcements" widget, owned by announcement-backend (it
        // owns announcements + their public-safe projection). Buffered behind the
        // status-page extension point - status-page never depends on announcement.
        registerAnnouncementStatusWidgets(
          env.getExtensionPoint(statusWidgetTypeExtensionPoint),
        );

        const db = database as SafeDatabase<typeof schema>;

        const cache = createAnnouncementCache({ cacheManager, logger });

        // Create and register the announcement router
        const router = createAnnouncementRouter(db, signalService, cache);
        rpc.registerRouter({ router, contract: announcementContract, legacyApi });

        // Register commands in the command palette
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [announcementSettingsPage] },
          commands: [
            {
              id: "create",
              label: "Create announcement",
              subtitle: "Create a new portal announcement",
              iconName: "Megaphone",
              route:
                resolveRoute(announcementRoutes.routes.manage) +
                "?action=create",
              gate: { anyRule: [announcementAccess.manage] },
            },
            {
              id: "manage",
              label: "Manage announcements",
              subtitle: "View and manage portal announcements",
              iconName: "Megaphone",
              // No shortcut: Shift+Cmd+A belongs to automations (a palette
              // chord opens exactly one command, see command-shortcuts.test.ts).
              route: resolveRoute(announcementRoutes.routes.manage),
              gate: { anyRule: [announcementAccess.manage] },
            },
          ],
        });
        return { announcementCache: cache };
      },
      afterPluginsReady: async ({ database, logger, initResult }) => {
        const { announcementCache } = initResult;
        const db = database as SafeDatabase<typeof schema>;

        // Clean up dismissals when a user is deleted
        env.onUserDeleted({
          handler: async ({ userId }) => {
            logger.debug(
              `Cleaning up announcement dismissals for deleted user: ${userId}`,
            );
            await db
              .delete(schema.announcementDismissals)
              .where(eq(schema.announcementDismissals.userId, userId));
            await announcementCache.invalidateUserActive(userId);
            logger.debug(
              `Cleaned up announcement dismissals for user: ${userId}`,
            );
          },
        }
        );

        logger.debug("✅ Announcement Backend afterPluginsReady complete.");
      },
    });
  },
});
