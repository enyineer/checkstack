import {
  createBackendPlugin,
  coreServices,
  createExtensionPoint,
  coreHooks,
  type NotificationStrategy,
} from "@checkstack/backend-api";
import {
  notificationCapabilities,
  notificationRoutes,
  pluginMetadata,
  notificationContract,
  notificationRoutingSettingsPage,
  notificationsSettingsPage } from "@checkstack/notification-common";
import { resolveRoute, type AccessRule } from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { extractErrorMessage } from "@checkstack/common";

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
import { createStrategyService } from "./strategy-service";
import {
  createSubscriptionSpecContributions,
  notificationSubscriptionExtensionPoint,
  persistSubscriptionSpec,
} from "./subscription-spec-contributions";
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
import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/backend-api";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import {
  createDigestStore,
  createScheduleStore,
  createThreadStore,
} from "./delivery-stores";
import { createInteractionStore } from "./interaction-stores";
import { createExternalDelivery } from "./external-delivery";
import { createInteractionsHandler } from "./interactions-handler";
import { flushDueDigests, pruneDeliveryState } from "./digest-flush";
import { buildNotificationGuidance } from "./guidance";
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
export {
  notificationSubscriptionExtensionPoint,
  type NotificationSubscriptionExtensionPoint,
} from "./subscription-spec-contributions";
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
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { notificationTourContribution } from "@checkstack/notification-common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const getBaseUrl = (): string | undefined => process.env.BASE_URL;

const DIGEST_FLUSH_QUEUE = "notification-digest-flush";
const DIGEST_FLUSH_JOB_ID = "notification-digest-flush";
const DIGEST_FLUSH_WORKER_GROUP = "notification-digest-flush-worker";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Create the strategy registry
    const strategyRegistry = createNotificationStrategyRegistry();

    // External-audience sink registry (e.g. status-page email subscribers). A
    // plugin contributes a sink via `notificationAudienceExtensionPoint`; the
    // dispatch path invokes them once per `notifyForSubscription`.
    const audienceRegistry = createNotificationAudienceRegistry();

    // What an "Acknowledge" button does, contributed by the owning domain plugin
    // (triage acknowledges a system's problems).
    const acknowledgeActions = createAcknowledgeActionRegistry();
    env.registerExtensionPoint(
      notificationAcknowledgeActionExtensionPoint,
      acknowledgeActions.extensionPoint,
    );

    // Register static access rules
    env.registerCapabilities(Object.values(notificationCapabilities));

    // Register the extension point
    env.registerExtensionPoint(notificationStrategyExtensionPoint, ({ plugin }) => ({
      addStrategy: (strategy) => {
        strategyRegistry.register(strategy, plugin);
      },
    }));
    env.registerExtensionPoint(
      notificationAudienceExtensionPoint,
      () => audienceRegistry.extensionPoint,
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
    // Subscription specs other plugins declare (incident, maintenance, ...),
    // persisted once every plugin has registered its notification target.
    const subscriptionSpecs = createSubscriptionSpecContributions();
    env.registerExtensionPoint(
      notificationSubscriptionExtensionPoint,
      subscriptionSpecs.extensionPoint,
    );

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
        queueManager: coreServices.queueManager,
        rpcClientAsUser: coreServices.rpcClientAsUser,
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
        queueManager,
        rpcClientAsUser,
      }) => {
        // ─── Automation Platform: triggers + artifact type ─────────────────
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of notificationTriggers) {
          automationTriggers.registerTrigger(trigger);
        }
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .registerArtifactType(notificationSendArtifactType);

        logger.debug("🔔 Initializing Notification Backend...");

        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env
          .getExtensionPoint(tourChapterExtensionPoint)
          .registerChapters(notificationTourContribution);

        // Late-bound hook sink. `afterPluginsReady` populates it once
        // `emitHook` is available; the router reads it lazily on every
        // dispatch, so until populated, delivery still works but no
        // automation triggers fire.
        const dispatchHookSinkRef: { current?: DispatchAttemptHookSink } = {};

        const db = database;
        const baseUrl =
          process.env.VITE_API_BASE_URL ?? "http://localhost:3000";

        // Create strategy service for config management (shared with afterPluginsReady)
        const strategyService = createStrategyService({
          db,
          configService: config,
          strategyRegistry,
        });

        const cache = createNotificationCache({ cacheManager, logger });

        // Durable state behind quiet hours / digests, threads and buttons. All
        // of it lives in Postgres, so every pod decides the same way.
        const scheduleStore = createScheduleStore({ db });
        const digestStore = createDigestStore({ db });
        const threadStore = createThreadStore({ db });
        const interactionStore = createInteractionStore({ db });
        const externalDelivery = createExternalDelivery({
          database: db,
          logger,
          strategyRegistry,
          strategyService,
          rpcApi: rpcClient,
          schedule: scheduleStore,
          digests: digestStore,
          threads: threadStore,
          interactions: interactionStore,
          acknowledgeActions,
          getDispatchHookSink: () => dispatchHookSinkRef.current,
          getBaseUrl,
        });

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
          scheduleStore,
          digestStore,
          threadStore,
          interactionStore,
          acknowledgeActions,
          externalDelivery,
        });
        rpc.registerRouter(router, notificationContract);

        // Buttons on chat messages call back here:
        // POST /api/notification/interactions/<strategyQualifiedId>. Each
        // strategy verifies its platform's signature; the platform maps the
        // clicker to a linked user and runs the action AS that user.
        rpc.registerHttpHandler(
          createInteractionsHandler({
            strategyRegistry,
            strategyService,
            interactions: interactionStore,
            acknowledgeActions,
            rpcClientAsUser,
            logger,
            getBaseUrl,
          }),
          "/interactions",
        );

        // Digest flush: every minute ONE pod (competing consumers) claims the
        // due held notifications and delivers one digest per (user, channel).
        // Claims are row locks in Postgres, so even overlapping ticks never
        // deliver an item twice. See `flushDueDigests`.
        const digestQueue =
          queueManager.getQueue<Record<string, never>>(DIGEST_FLUSH_QUEUE);
        await digestQueue.consume(
          async () => {
            const now = new Date();
            try {
              const flushed = await flushDueDigests({
                store: digestStore,
                deliver: (args) => externalDelivery.deliverDigest(args),
                logger,
                now,
                claimToken: randomUUID(),
              });
              if (flushed.claimed > 0) {
                logger.debug(
                  `[digest] flushed ${flushed.digestsDelivered} digest(s), dropped ${flushed.digestsDropped}, failed ${flushed.digestsFailed}`,
                );
              }
              await pruneDeliveryState({
                digests: digestStore,
                interactions: interactionStore,
                threads: threadStore,
                now,
              });
            } catch (error) {
              logger.warn(
                `[digest] flush failed: ${extractErrorMessage(error)}`,
              );
            }
          },
          { consumerGroup: DIGEST_FLUSH_WORKER_GROUP, maxRetries: 0 },
        );
        await digestQueue.scheduleRecurring(
          {},
          { jobId: DIGEST_FLUSH_JOB_ID, cronPattern: "* * * * *" },
        );

        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildNotificationGuidance()) {
          guidance.contribute(section);
        }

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
        env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({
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
        return { strategyService, dispatchHookSinkRef };
      },
      afterPluginsReady: async ({
        database,
        logger,
        onHook,
        emitHook,
        initResult: { strategyService, dispatchHookSinkRef },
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
          automationActionsExt.registerAction(action);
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
            await strategyService.deleteUserPreferences(userId);
            // Delete subscriptions (has userId reference)
            await db
              .delete(schema.notificationSubscriptions)
              .where(eq(schema.notificationSubscriptions.userId, userId));
            // Delete notifications for this user
            await db
              .delete(schema.notifications)
              .where(eq(schema.notifications.userId, userId));
            // Delivery schedule, held digest items, thread roots, linked chat
            // accounts and unused button handles of the user.
            await db
              .delete(schema.notificationUserDeliverySettings)
              .where(eq(schema.notificationUserDeliverySettings.userId, userId));
            await db
              .delete(schema.notificationChannelDeliveryPrefs)
              .where(eq(schema.notificationChannelDeliveryPrefs.userId, userId));
            await db
              .delete(schema.notificationDigestItems)
              .where(eq(schema.notificationDigestItems.userId, userId));
            await db
              .delete(schema.notificationThreadMessages)
              .where(eq(schema.notificationThreadMessages.userId, userId));
            await createInteractionStore({ db }).deleteIdentitiesOfUser({
              userId,
            });
            logger.debug(`Cleaned up notifications for user: ${userId}`);
          },
          { mode: "work-queue", workerGroup: "user-cleanup" }
        );

        // Persist the subscription specs plugins declared, once every plugin's
        // own `afterPluginsReady` has run (the targets they point at, e.g.
        // catalog's systems and groups, are registered by then).
        onHook(
          coreHooks.pluginsReady,
          async () => {
            await subscriptionSpecs.flush({
              logger,
              persist: (input) => persistSubscriptionSpec({ database: db, input }),
            });
          },
          { mode: "instance-local" },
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

// Acknowledge button actions (domain plugins contribute what a click does).
// (The extension point itself lives in @checkstack/backend-api so domain
// plugins need not depend on this package.)

// Shared digest model + fallback for strategies' `sendDigest()`.
export {
  toRichDigest,
  buildDigestPlainPayload,
  DIGEST_MAX_ITEMS,
  type RichDigest,
  type RichDigestItem,
} from "./rich-digest";
