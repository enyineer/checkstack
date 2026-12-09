import {
  createBackendPlugin,
  coreServices,
  createExtensionPoint,
  coreHooks,
  type NotificationStrategy,
} from "@checkstack/backend-api";
import {
  notificationAccessRules,
  notificationCapabilities,
  notificationRoutes,
  pluginMetadata,
  notificationContract,
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
} from "@checkstack/notification-common";
import {
  resolveRoute,
  type PluginMetadata,
  type AccessRule,
} from "@checkstack/common";
import { registerSearchProvider } from "@checkstack/command-backend";
import { eq } from "drizzle-orm";

import * as schema from "./schema";
import { createNotificationRouter } from "./router";
import {
  createNotificationAudienceRegistry,
  notificationAudienceExtensionPoint,
} from "./audience";
import {
  createNotificationResourceAccessRegistry,
  notificationResourceAccessExtensionPoint,
} from "./resource-access";
import { createNotificationCache } from "./cache";
import { authHooks } from "@checkstack/auth-backend";
import { createOAuthCallbackHandler } from "./oauth-callback-handler";
import { createStrategyService, type StrategyService } from "./strategy-service";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationTriggerExtensionPoint,
} from "@checkstack/automation-backend";
import {
  notificationActions,
  notificationSendArtifactType,
  notificationTriggers,
} from "./automations";
import { notificationHooks } from "./hooks";
import type { DispatchAttemptHookSink } from "./delivery-attempts";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Extension Point
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface NotificationStrategyExtensionPoint {
  /**
   * Register a notification strategy.
   * The strategy will be namespaced by the plugin's ID automatically.
   */
  addStrategy<TConfig, TUserConfig, TLayoutConfig>(
    strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig>,
    pluginMetadata: PluginMetadata
  ): void;
}

export const notificationStrategyExtensionPoint =
  createExtensionPoint<NotificationStrategyExtensionPoint>(
    "notification.strategyExtensionPoint"
  );

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Shared render helpers for notification strategies
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export { SUBJECT_STATUS_EMOJI, IMPORTANCE_EMOJI } from "./render";
// Shared subject-render helpers (single-sourced in notification-common).
// Re-exported here so strategy plugins import them alongside
// `SUBJECT_STATUS_EMOJI` from `@checkstack/notification-backend` without
// taking a direct dependency on notification-common.
export {
  renderSubjectsAsPlainText,
  renderSubjectsAsMarkdown,
  renderSubjectsAsHtml,
  renderSubjectLabel,
  type SubjectLinkStyle,
} from "@checkstack/notification-common";
export { postJson } from "./post-json";
export type { PostJsonOptions, PostJsonResult } from "./post-json";
export {
  createWebhookFetch,
  validateWebhookUrl,
  WebhookRedirectError,
  WEBHOOK_EGRESS_DENY_CIDRS,
} from "./egress";
export type { WebhookEgressOptions, WebhookUrlValidation } from "./egress";

// External-audience fan-out (status-page email subscribers, ...).
export { notificationAudienceExtensionPoint } from "./audience";
export type {
  NotificationAudienceEvent,
  NotificationAudienceSink,
  NotificationAudienceExtensionPoint,
} from "./audience";

// Resource read-access for notification groups (contributed by the plugin that
// owns a notification target type, e.g. catalog for systems/groups).
export { notificationResourceAccessExtensionPoint } from "./resource-access";
export type {
  NotificationReadPrincipal,
  NotificationResourceAccessResolver,
  NotificationResourceAccessExtensionPoint,
} from "./resource-access";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Registry Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export {
  createNotificationStrategyRegistry,
  type NotificationStrategyRegistryWithRules,
} from "./strategy-registry";

import { createNotificationStrategyRegistry } from "./strategy-registry";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Set in `init`, read by `afterPluginsReady`'s user-cleanup hook. Module-scoped
// holder bridges init() -> afterPluginsReady() (mirrors healthcheck-backend's
// `storedEmitHook`). Pod-local service handle, not queryable current state.
let storedStrategyService: StrategyService | undefined;

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Create the strategy registry
    const strategyRegistry = createNotificationStrategyRegistry();

    // External-audience sink registry (e.g. status-page email subscribers). A
    // plugin contributes a sink via `notificationAudienceExtensionPoint`; the
    // dispatch path invokes them once per `notifyForSubscription`.
    const audienceRegistry = createNotificationAudienceRegistry();

    // Register static access rules
    env.registerAccessRules(notificationAccessRules);
    env.registerCapabilities(Object.values(notificationCapabilities));

    // Register the extension point
    env.registerExtensionPoint(notificationStrategyExtensionPoint, {
      addStrategy: (strategy, metadata) => {
        strategyRegistry.register(strategy, metadata);
      },
    });
    env.registerExtensionPoint(
      notificationAudienceExtensionPoint,
      audienceRegistry.extensionPoint,
    );

    // Resource read-access resolvers: the plugin owning a notification target
    // type (catalog for systems/groups) contributes who may READ its
    // resources, so resource-tied groups are only listed to, subscribable by,
    // and delivered to readers.
    const resourceAccessRegistry = createNotificationResourceAccessRegistry();
    env.registerExtensionPoint(
      notificationResourceAccessExtensionPoint,
      resourceAccessRegistry.extensionPoint,
    );

    // ─── Automation Platform: triggers + artifact type ─────────────────
    const automationTriggers = env.getExtensionPoint(
      automationTriggerExtensionPoint,
    );
    for (const trigger of notificationTriggers) {
      automationTriggers.registerTrigger(trigger, pluginMetadata);
    }
    env
      .getExtensionPoint(automationArtifactTypeExtensionPoint)
      .registerArtifactType(notificationSendArtifactType, pluginMetadata);

    // Late-bound hook sink. `afterPluginsReady` populates it once
    // `emitHook` is available; the router reads it lazily on every
    // dispatch, so until populated, delivery still works but no
    // automation triggers fire.
    const dispatchHookSinkRef: { current?: DispatchAttemptHookSink } = {};

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        config: coreServices.config,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        auth: coreServices.auth,
      },
      init: async ({
        logger,
        database,
        rpc,
        rpcClient,
        config,
        signalService,
        cacheManager,
        auth,
      }) => {
        logger.debug("🔔 Initializing Notification Backend...");

        const db = database;
        const baseUrl =
          process.env.VITE_API_BASE_URL ?? "http://localhost:3000";

        // Create strategy service for config management (shared with afterPluginsReady)
        const strategyService = createStrategyService({
          db,
          configService: config,
          strategyRegistry,
        });

        // Store for afterPluginsReady access
        storedStrategyService = strategyService;

        const cache = createNotificationCache({ cacheManager, logger });

        // Create and register the notification router with strategy registry
        const router = createNotificationRouter({
          database: db,
          configService: config,
          signalService,
          strategyRegistry,
          rpcApi: rpcClient,
          logger,
          cache,
          getDispatchHookSink: () => dispatchHookSinkRef.current,
          getAudienceSinks: () => audienceRegistry.list(),
          getResourceAccessResolver: (targetTypeId) =>
            resourceAccessRegistry.get(targetTypeId),
        });
        rpc.registerRouter(router, notificationContract);

        // Register OAuth callback handler for strategy OAuth flows
        const oauthHandler = createOAuthCallbackHandler({
          db,
          configService: config,
          strategyRegistry,
          baseUrl,
          logger,
          getRequestUserId: async (req) => {
            const principal = await auth.authenticate(req);
            return principal && "id" in principal ? principal.id : undefined;
          },
        });
        rpc.registerHttpHandler(oauthHandler, "/oauth");

        // Settings > Notifications and Settings > Notification routing
        // (palette results + command.findSettings, gated by the descriptors),
        // plus the "Notification settings" navigation command.
        registerSearchProvider({
          pluginMetadata,
          settings: {
            pages: [notificationsSettingsPage, notificationRoutingSettingsPage],
          },
          commands: [
            {
              id: "settings",
              title: "Notification settings",
              subtitle: "Manage notification channels and subscriptions",
              iconName: "Bell",
              route: resolveRoute(notificationRoutes.routes.settings),
            },
          ],
        });

        logger.debug("✅ Notification Backend initialized.");
      },
      afterPluginsReady: async ({
        database,
        logger,
        onHook,
        emitHook,
      }) => {
        const db = database;

        // Populate the late-bound dispatch hook sink. After this
        // point every external delivery attempt also fires the
        // matching automation trigger.
        dispatchHookSinkRef.current = {
          onDelivered: (event) =>
            emitHook(notificationHooks.delivered, event),
          onFailed: (event) =>
            emitHook(notificationHooks.failed, event),
        };

        // Register automation actions. The send action calls
        // `sendTransactional` through the run's `rpcClient` (the automation's
        // `runAs` service account), so no client is captured here.
        const automationActionsExt = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of notificationActions) {
          automationActionsExt.registerAction(action, pluginMetadata);
        }

        // Log registered strategies
        const strategies = strategyRegistry.getStrategies();
        logger.debug(
          `📧 Registered ${
            strategies.length
          } notification strategies: ${strategies
            .map((s) => s.qualifiedId)
            .join(", ")}`
        );

        // Emit dynamic access rules for strategies
        const newAccessRules = strategyRegistry.getNewAccessRules();
        if (newAccessRules.length > 0) {
          logger.debug(
            `🔐 Registering ${newAccessRules.length} dynamic strategy access rules`
          );

          // Group access rules by owner plugin and emit hooks
          const byPlugin = new Map<string, AccessRule[]>();
          for (const item of newAccessRules) {
            const existing = byPlugin.get(item.ownerPluginId) ?? [];
            existing.push(item.accessRule);
            byPlugin.set(item.ownerPluginId, existing);
          }

          // Emit access rules registered hook for each plugin's rules
          for (const [ownerPluginId, accessRules] of byPlugin) {
            await emitHook(coreHooks.accessRulesRegistered, {
              pluginId: ownerPluginId,
              accessRules,
            });
          }
        }

        // Subscribe to user deletion to clean up notifications and subscriptions
        onHook(
          authHooks.userDeleted,
          async ({ userId }) => {
            logger.debug(
              `Cleaning up notifications for deleted user: ${userId}`
            );
            // Delete user notification preferences via ConfigService
            if (storedStrategyService) {
              await storedStrategyService.deleteUserPreferences(userId);
            }
            // Delete subscriptions (has userId reference)
            await db
              .delete(schema.notificationSubscriptions)
              .where(eq(schema.notificationSubscriptions.userId, userId));
            // Delete notifications for this user
            await db
              .delete(schema.notifications)
              .where(eq(schema.notifications.userId, userId));
            logger.debug(`Cleaned up notifications for user: ${userId}`);
          },
          { mode: "work-queue", workerGroup: "user-cleanup" }
        );

        logger.debug("✅ Notification Backend afterPluginsReady complete.");
      },
    });
  },
});

// Shared channel-neutral rich model + per-format escaping for delivery
// strategies (Discord embeds, Slack Block Kit, Teams cards, Telegram HTML, ...).
export {
  toRichNotification,
  buildPlainTextMessage,
  safeHttpUrl,
  stripUnsafeMarkdownLinks,
  truncateText,
  escapeHtml,
  escapeSlackText,
  escapeDiscordText,
  escapeTelegramMarkdownV2,
  omittedSubjectCount,
  DISCORD_NO_MENTIONS,
  RICH_MAX_FIELDS,
  RICH_MAX_SUBJECTS,
  type RichNotification,
} from "./rich-message";
