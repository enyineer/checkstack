import {
  createBackendPlugin,
  coreServices,
  createExtensionPoint,
  coreHooks,
  defineNotificationStrategy,
  type NotificationStrategy,
  configRegistryValidatorExtensionPoint,
} from "@checkstack/backend-api";
import { createNotificationConfigValidator } from "./config-registry-validator";
import {
  notificationCapabilities,
  notificationRoutes,
  pluginMetadata,
  notificationContract,
  retentionSettings,
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
  NOTIFICATION_RECEIVED,
} from "@checkstack/notification-common";
import {
  extractErrorMessage,
  resolveRoute,
  type AccessRule,
} from "@checkstack/common";
import { createScopedCache } from "@checkstack/cache-api";
import { createIdentityService } from "./identity-service";
import { createIdentityStore } from "./identity-store";
import { createIdentitySettingsStore } from "./identity-settings";
import {
  clientMetadataPath,
  createIdentityCallbackHandler,
} from "./identity-router";
import { createWebhookFetch } from "./egress";
import {
  IdentitySyncPayloadSchema,
  identitySyncJob,
  identitySyncJobId,
  identitySyncWorker,
} from "./jobs";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend";

import * as schema from "./schema";
import { createNotificationRouter } from "./router";
import { createAudienceDispatchClaims } from "./audience-dispatch";
import {
  createNotificationAudienceRegistry,
  notificationAudienceExtensionPoint,
} from "./audience";
import {
  createNotificationResourceAccessRegistry,
  notificationResourceAccessExtensionPoint,
} from "./resource-access";
import { createNotificationCache } from "./cache";
import { createOAuthCallbackHandler } from "./oauth-callback-handler";
import { createStrategyService } from "./strategy-service";
import {
  createFollowContributions,
  notificationFollowExtensionPoint,
  persistAlertType,
  persistTarget,
} from "./follow-contributions";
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
import { digestFlushJob, retentionPurgeJob } from "./jobs";
import { runRetentionPurge } from "./retention";
import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/backend-api";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import {
  createDigestStore,
  createScheduleStore,
  createThreadStore,
} from "./delivery-stores";
import { createInteractionStore } from "./interaction-stores";
import { AuthApi, authGrantHooks } from "@checkstack/auth-common";
import { linkCodeChannelExtensionPoint } from "@checkstack/auth-backend";
import { createLinkCodeChannelProvider } from "./link-code-channels";
import { createTeamChannelService, TEAM_DELIVERY_RETENTION_MS } from "./team-channels";
import { createProposeTeamChannelTool } from "./team-channel-propose-tool";
import { createExternalDelivery } from "./external-delivery";
import { createInteractionsHandler } from "./interactions-handler";
import {
  flushDueDigests,
  pruneDeliveryState,
  routeDigestDelivery,
} from "./digest-flush";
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
  register<TConfig, TUserConfig, TLayoutConfig, TTeamAddress = undefined, TPersonalAddress = unknown>(
    strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress>,
  ): void;
}

/**
 * Register a notification delivery strategy (email, chat, push, ...).
 */
export const notificationStrategyExtensionPoint =
  createExtensionPoint<NotificationStrategyExtensionPoint>(
    "notification.strategy"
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
  notificationFollowExtensionPoint,
  type NotificationFollowExtensionPoint,
} from "./follow-contributions";
export type {
  NotificationAudienceEvent,
  NotificationAudienceSink,
  NotificationAudienceExtensionPoint,
} from "./audience";

// Resource read-access for notification groups (contributed by the plugin that
// owns a notification target type, e.g. catalog for systems/groups).
export {
  notificationResourceAccessExtensionPoint,
  principalKey,
  createRuleGatedAccessResolver,
  createResourceGatedAccessResolver,
} from "./resource-access";
export type {
  NotificationReadPrincipal,
  NotificationUserReadPrincipal,
  NotificationTeamReadPrincipal,
  NotificationResourceAccessResolver,
  NotificationResourceAccessExtensionPoint,
  RuleGatedAuthClient,
  ResourceGatedAuthClient,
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
import { homeCoverageGapExtensionPoint } from "@checkstack/triage-backend";
import { createNoAlertRouteCoverageGap } from "./coverage-gap";
import { notificationTourContribution } from "@checkstack/notification-common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { publicBaseUrl } from "./public-base-url";

const getBaseUrl = (): string | undefined => process.env.BASE_URL;

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Create the strategy registry
    const strategyRegistry = createNotificationStrategyRegistry();

    // External-audience sink registry (e.g. status-page email subscribers). A
    // plugin contributes a sink via `notificationAudienceExtensionPoint`; the
    // dispatch path invokes them once per `notifyFollowers`.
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
      // Erased at the registry boundary through the typed helper (no cast).
      register: (strategy) => {
        strategyRegistry.register(defineNotificationStrategy(strategy), plugin);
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
    // Followable targets and alert types other plugins declare (catalog's
    // systems, incident's incidents, ...), persisted once every plugin is ready.
    const follows = createFollowContributions();
    env.registerExtensionPoint(
      notificationFollowExtensionPoint,
      follows.extensionPoint,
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
        rpcClientAsUser: coreServices.rpcClientAsUser,
        settings: coreServices.settings,
        verification: coreServices.verification,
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
        rpcClientAsUser,
        settings,
        verification,
      }) => {
        // ─── Automation Platform: triggers + artifact type ─────────────────
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of notificationTriggers) {
          automationTriggers.register(trigger);
        }
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(notificationSendArtifactType);

        logger.debug("🔔 Initializing Notification Backend...");

        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env
          .getExtensionPoint(tourChapterExtensionPoint)
          .register(notificationTourContribution);

        // Late-bound hook sink. `afterPluginsReady` populates it once
        // `emitHook` is available; the router reads it lazily on every
        // dispatch, so until populated, delivery still works but no
        // automation triggers fire.
        const dispatchHookSinkRef: { current?: DispatchAttemptHookSink } = {};

        const db = database;
        // Home's "without alert route" coverage gap.
        env
          .getExtensionPoint(homeCoverageGapExtensionPoint)
          .registerCoverageGap(createNoAlertRouteCoverageGap({ db }));
        // The public origin (BASE_URL): OAuth returns, the channel sign-in
        // callback and client metadata are reached by browsers and providers.
        const baseUrl = publicBaseUrl({ env: process.env });

        // Create strategy service for config management (shared with afterPluginsReady)
        const strategyService = createStrategyService({
          db,
          configService: config,
        });

        const cache = createNotificationCache({ cacheManager, logger });

        // Durable state behind quiet hours / digests, threads and buttons. All
        // of it lives in Postgres, so every pod decides the same way.
        const scheduleStore = createScheduleStore({ db });
        const digestStore = createDigestStore({ db });
        const threadStore = createThreadStore({ db });
        const interactionStore = createInteractionStore({ db });
        // Personal channel identities (proven addresses, directory sync,
        // sign-in, the upgrade import). All state is in Postgres.
        const identity = createIdentityService({
          store: createIdentityStore({ db }),
          settings: createIdentitySettingsStore({ configService: config }),
          strategyRegistry,
          strategyService,
          verification,
          auth: {
            listUserIdentityFacts: (input) =>
              rpcClient.forPlugin(AuthApi).listUserIdentityFacts(input),
          },
          notifyInApp: async ({ userId, title, body, actionUrl, collapseKey }) => {
            const [row] = await db
              .insert(schema.notifications)
              .values({
                userId,
                title,
                body,
                importance: "info",
                action: { label: "Open your channels", url: actionUrl },
                collapseKey,
              })
              .returning({ id: schema.notifications.id });
            await cache.invalidateForUser(userId);
            if (row) {
              void signalService.sendToUser(NOTIFICATION_RECEIVED, userId, {
                id: row.id,
                title,
                body,
                importance: "info",
              });
            }
          },
          jwksCache: createScopedCache({
            pluginId: "notification-identity",
            provider: cacheManager.getProvider(),
          }),
          logger,
          callbackUrl: `${baseUrl.replace(/\/$/, "")}/api/notification/identity/callback`,
          clientMetadataUrl: (strategyId) =>
            `${baseUrl.replace(/\/$/, "")}${clientMetadataPath({ strategyId })}`,
          channelsPath: resolveRoute(notificationRoutes.routes.settingsSection, {
            section: "channels",
          }),
          adminChannelsPath: resolveRoute(notificationRoutes.routes.routingSection, {
            section: "channels",
          }),
          createFetch: () => createWebhookFetch({ logger }),
        });
        const identitySync = env.registerWorker({
          ...identitySyncWorker,
          payload: IdentitySyncPayloadSchema,
          handler: async ({ strategyId }) => {
            const result = await identity.syncDirectory({ strategyId });
            logger.debug(
              `[identity] Synced ${strategyId}: ${result.skipped ?? `${result.suggested} suggested, ${result.paused} paused, ${result.resumed} resumed`}`,
            );
          },
        });
        const enqueueIdentitySync = async ({ strategyId }: { strategyId: string }) => {
          await identitySync.enqueue(
            { strategyId },
            { jobId: identitySyncJobId({ strategyId, at: new Date() }) },
          );
        };
        env.registerJob({
          ...identitySyncJob,
          run: async () => {
            await identity.pruneSignIns();
            for (const strategy of identity.strategiesWithDirectory()) {
              await enqueueIdentitySync({ strategyId: strategy.qualifiedId });
            }
          },
        });
        rpc.registerHttpHandler(
          createIdentityCallbackHandler({
            identity,
            frontendBaseUrl: () => getBaseUrl() ?? baseUrl,
            getRequestUserId: async (req) => {
              const principal = await auth.authenticate(req);
              return principal && "id" in principal ? principal.id : undefined;
            },
          }),
          "/identity",
        );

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
          identityContacts: identity.contactsFor,
        });

        // Create and register the notification router with strategy registry
        // Team channels: a team's shared destinations (see team-channels.ts).
        const teamChannels = createTeamChannelService({
          database: db,
          logger,
          strategyRegistry,
          strategyService,
          configService: config,
          authClient: rpcClient.forPlugin(AuthApi),
          verification,
          cacheScope: cache.scope,
          getResourceAccessResolver: (targetTypeId) =>
            resourceAccessRegistry.get(targetTypeId),
          digests: digestStore,
          interactions: interactionStore,
          acknowledgeActions,
          buildDigest: (args) => externalDelivery.buildDigest(args),
        });
        env
          .getExtensionPoint(aiToolExtensionPoint)
          .register(createProposeTeamChannelTool({ teamChannels }));

        const audienceClaims = createAudienceDispatchClaims({ db });
        const router = createNotificationRouter({
          audienceClaims,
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
          verification,
          teamChannels,
          identity,
          enqueueIdentitySync,
        });
        // "Send me a code" on auth's sign-in waiting page: deliver a link code
        // to a user's CONFIRMED channel (see link-code-channels.ts).
        env.getExtensionPoint(linkCodeChannelExtensionPoint).register(
          createLinkCodeChannelProvider({
            strategies: () => strategyRegistry.getStrategies(),
            strategyService,
            listIdentities: ({ userId }) =>
              interactionStore.listIdentities({ userId }),
            listPersonalContacts: ({ userId }) =>
              identity.provenContactsOf({ userId }),
            getUserName: async ({ userId }) => {
              const user = await rpcClient
                .forPlugin(AuthApi)
                .getUserById({ userId });
              return user?.name ?? undefined;
            },
            logger,
          }),
        );

        // The retention get / update procedures are served by the platform.
        env.registerSettings(retentionSettings);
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
            verification,
            getUser: async ({ userId }) => {
              const user = await rpcClient
                .forPlugin(AuthApi)
                .getUserById({ userId });
              return user
                ? { name: user.name ?? user.email, email: user.email }
                : undefined;
            },
            logger,
            getBaseUrl,
          }),
          "/interactions",
        );

        // Retention: once a day ONE pod deletes notifications older than the
        // configured window, when retention is enabled (default: off).
        env.registerJob({
          ...retentionPurgeJob,
          run: async ({ logger: jobLogger }) => {
            await runRetentionPurge({
              db: database,
              settings,
              logger: jobLogger,
            });
          },
        });

        // Digest flush: every minute ONE pod (competing consumers) claims the
        // due held notifications and delivers one digest per (user, channel).
        // Claims are row locks in Postgres, so even overlapping ticks never
        // deliver an item twice. See `flushDueDigests`.
        env.registerJob({
          ...digestFlushJob,
          run: async ({ logger: jobLogger }) => {
            const now = new Date();
            const flushed = await flushDueDigests({
              store: digestStore,
              deliver: routeDigestDelivery({
                person: (args) => externalDelivery.deliverDigest(args),
                teamChannel: (args) => teamChannels.deliverDigest(args),
              }),
              logger,
              now,
              claimToken: randomUUID(),
            });
            if (flushed.claimed > 0) {
              jobLogger.debug(
                `flushed ${flushed.digestsDelivered} digest(s), dropped ${flushed.digestsDropped}, failed ${flushed.digestsFailed}`,
              );
            }
            await pruneDeliveryState({
              digests: digestStore,
              interactions: interactionStore,
              threads: threadStore,
              now,
            });
            await teamChannels.prune({
              before: new Date(now.getTime() - TEAM_DELIVERY_RETENTION_MS),
            });
            await audienceClaims.prune({
              before: new Date(now.getTime() - TEAM_DELIVERY_RETENTION_MS),
            });
          },
        });

        // The AI dry run checks strategy configs against the strategy schema.
        env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(
          createNotificationConfigValidator({ strategyRegistry }),
        );

        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildNotificationGuidance()) {
          guidance.register(section);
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
        env.getExtensionPoint(searchProviderExtensionPoint).register({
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
        return {
          strategyService,
          dispatchHookSinkRef,
          teamChannels,
          identity,
          enqueueIdentitySync,
        };
      },
      afterPluginsReady: async ({
        database,
        logger,
        onHook,
        emitHook,
        initResult: {
          strategyService,
          dispatchHookSinkRef,
          teamChannels,
          identity,
          enqueueIdentitySync,
        },
      }) => {
        const db = database;

        // A deleted team takes its channels and follows with it. One pod
        // claims each change (work-queue); auth stays ignorant of the listener.
        onHook(
          authGrantHooks.teamGrantsChanged,
          async (change) => {
            if (change.objectType !== undefined) return;
            await teamChannels.removeDeletedTeams({ teamIds: change.teamIds });
          },
          { mode: "work-queue", workerGroup: "notification-team-channel-cleanup" },
        );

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
          automationActionsExt.register(action);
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
        env.onUserDeleted(
          async ({ userId }) => {
            logger.debug(
              `Cleaning up notifications for deleted user: ${userId}`
            );
            // Delete user notification preferences via ConfigService
            await strategyService.deleteUserPreferences(userId);
            // Delete follows and mutes
            await db
              .delete(schema.notificationFollows)
              .where(eq(schema.notificationFollows.userId, userId));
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
            // Personal channel identities and in-flight sign-ins.
            await identity.removeUser({ userId });
            logger.debug(`Cleaned up notifications for user: ${userId}`);
          },
        );

        // Persist the follow targets and alert types plugins declared, once
        // every plugin is ready (targets first, so alert types can name them).
        onHook(
          coreHooks.pluginsReady,
          async () => {
            await follows.flush({
              logger,
              persist: {
                target: (record) => persistTarget({ database: db, record }),
                alertType: async (record) => {
                  const { migratedFollows } = await persistAlertType({ db, record });
                  if (migratedFollows > 0) {
                    logger.info(
                      `Turned ${migratedFollows} subscriptions into follows of ${record.alertTypeId}`,
                    );
                  }
                },
              },
            });
          },
          { mode: "instance-local" },
        );

        // Upgrade: keep the addresses people saved in the old per-user
        // settings (no outside calls), then queue the one-time check against
        // each channel's directory. Both are idempotent, so N pods booting is
        // harmless; the sync job dedupes per channel and minute.
        for (const strategy of identity.personalStrategies()) {
          try {
            await identity.ensureLegacyImported(strategy);
            if (strategy.personal.directory) {
              await enqueueIdentitySync({ strategyId: strategy.qualifiedId });
            }
          } catch (error) {
            logger.error(
              `[identity] Upgrade of ${strategy.qualifiedId} failed (retried on the next boot or sync): ${extractErrorMessage(error)}`,
            );
          }
        }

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
