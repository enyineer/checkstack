import { legacyApi } from "./legacy-api";
import { DeliveryRetryPayloadSchema, deliveryRetryJobId, deliveryRetryWorker, type EnqueueDeliveryRetry } from "./delivery-retry";
import {
  createWebhookFetch,
  defineNotificationStrategy,
  deliveryReportServiceRef,
  directAcknowledgeServiceRef,
  notificationAcknowledgeActionExtensionPoint,
  notificationAudienceExtensionPoint,
  notificationFollowExtensionPoint,
  notificationHooks,
  notificationResourceAccessExtensionPoint,
  notificationStrategyExtensionPoint,
  type DeliveryReportService,
  type DirectAcknowledgeService,
} from "@checkstack/notification-backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import {
  runUpgradeStep,
  createBackendPlugin,
  coreServices,
  coreHooks,
  configRegistryValidatorExtensionPoint,
} from "@checkstack/backend-api";
import { createLinkingUserReader } from "./linking-user";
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
  type Logger,
} from "@checkstack/common";
import { createScopedCache } from "@checkstack/cache-api";
import { createIdentityService } from "./identity-service";
import { createIdentityStore } from "./identity-store";
import { createIdentitySettingsStore } from "./identity-settings";
import {
  clientMetadataPath,
  createIdentityCallbackHandler,
} from "./identity-router";
import {
  IdentitySyncPayloadSchema,
  identitySyncJob,
  identitySyncJobId,
  identitySyncWorker,
} from "./jobs";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend-api";

import * as schema from "./schema";
import { fanOutResumeJob } from "./fan-out";
import { createNotificationRouter } from "./router";
import { createAudienceDispatchClaims } from "./audience-dispatch";
import { createNotificationAudienceRegistry } from "./audience";
import { createNotificationResourceAccessRegistry } from "./resource-access";
import { createNotificationCache } from "./cache";
import { createOAuthCallbackHandler } from "./oauth-callback-handler";
import { createStrategyService } from "./strategy-service";
import {
  createFollowContributions,
  persistAlertType,
  persistTarget,
} from "./follow-contributions";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint, automationTriggerExtensionPoint } from "@checkstack/automation-backend-api";
import {
  notificationActions,
  notificationSendArtifactType,
  notificationTriggers,
} from "./automations";
import { digestFlushJob, retentionPurgeJob } from "./jobs";
import { runRetentionPurge } from "./retention";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import {
  createDigestStore,
  createScheduleStore,
  createThreadStore,
} from "./delivery-stores";
import { createInteractionStore } from "./interaction-stores";
import { createDirectAcknowledge } from "./direct-acknowledge";
import { AuthApi, authGrantHooks } from "@checkstack/auth-common";
import { linkCodeChannelExtensionPoint } from "@checkstack/auth-backend-api";
import { createLinkCodeChannelProvider } from "./link-code-channels";
import { createTeamChannelService, TEAM_DELIVERY_RETENTION_MS } from "./team-channels";
import { createProposeTeamChannelTool } from "./team-channel-propose-tool";
import { createExternalDelivery } from "./external-delivery";
import {
  createInteractionsHandler,
  MAX_INTERACTION_BODY_BYTES,
} from "./interactions-handler";
import {
  flushDueDigests,
  pruneDeliveryState,
  routeDigestDelivery,
} from "./digest-flush";
import { buildNotificationGuidance } from "./guidance";
import {
  createDeliveryReports,
  type DispatchAttemptHookSink,
} from "./delivery-attempts";

import { createNotificationStrategyRegistry } from "./strategy-registry";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { triageCoverageGapExtensionPoint } from "@checkstack/triage-backend-api";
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
    // Create the strategy registry (a strategy's `dispose` failing on
    // uninstall is logged once the logger exists).
    let disposeLogger: Logger | undefined;
    const strategyRegistry = createNotificationStrategyRegistry({
      onDisposeError: ({ qualifiedId, error }) => {
        disposeLogger?.error(
          `Notification strategy ${qualifiedId} failed to dispose: ${extractErrorMessage(error)}`,
        );
      },
    });

    // External-audience sink registry (e.g. status-page email subscribers). A
    // plugin contributes a sink via `notificationAudienceExtensionPoint`; the
    // dispatch path invokes them once per `notifyFollowers`.
    const audienceRegistry = createNotificationAudienceRegistry();

    // What an "Acknowledge" button does, contributed by the owning domain plugin
    // (triage acknowledges a system's problems).
    const acknowledgeActions = createAcknowledgeActionRegistry();
    env.registerExtensionPoint({
      ref: notificationAcknowledgeActionExtensionPoint,
      create: acknowledgeActions.extensionPoint,
    }
    );

    // Channels that know who answered (a phone call) resolve an acknowledge
    // handle through this bridge; it is wired to the real service in init().
    let directAcknowledge: DirectAcknowledgeService | undefined;
    env.registerService({
      ref: directAcknowledgeServiceRef,
      impl: {
      acknowledge: (args) => {
        if (!directAcknowledge) {
          throw new Error("notification: direct acknowledge not initialized yet");
        }
        return directAcknowledge.acknowledge(args);
      },
      isStillNeeded: async (args) =>
        directAcknowledge ? directAcknowledge.isStillNeeded(args) : true,
    },
    });

    let deliveryReports: DeliveryReportService | undefined;
    env.registerService({
      ref: deliveryReportServiceRef,
      impl: {
        report: (args) => {
          if (!deliveryReports) {
            throw new Error("notification: delivery reports not initialized yet");
          }
          return deliveryReports.report(args);
        },
      },
    });

    // Register static access rules
    env.registerCapabilities(Object.values(notificationCapabilities));

    // Register the extension point
    env.registerExtensionPoint({
      ref: notificationStrategyExtensionPoint,
      create: ({ plugin }) => ({
      // Erased at the registry boundary through the typed helper (no cast).
      register: (strategy) => {
        strategyRegistry
          .forPlugin({ plugin })
          .register({ strategy: defineNotificationStrategy(strategy) });
      },
    }),
    });
    env.registerExtensionPoint({
      ref: notificationAudienceExtensionPoint,
      create: audienceRegistry.extensionPoint,
    }
    );

    // Resource read-access resolvers: the plugin owning a notification target
    // type (catalog for systems/groups) contributes who may READ its
    // resources, so resource-tied groups are only listed to, subscribable by,
    // and delivered to readers.
    const resourceAccessRegistry = createNotificationResourceAccessRegistry();
    env.registerExtensionPoint({
      ref: notificationResourceAccessExtensionPoint,
      create: resourceAccessRegistry.extensionPoint,
    }
    );
    // Followable targets and alert types other plugins declare (catalog's
    // systems, incident's incidents, ...), persisted once every plugin is ready.
    const follows = createFollowContributions();
    env.registerExtensionPoint({ ref: notificationFollowExtensionPoint, create: follows.extensionPoint }
    );

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        advisoryLock: coreServices.advisoryLock,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        config: coreServices.config,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        auth: coreServices.auth,
        rpcClientAsUser: hostServices.rpcClientAsUser,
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

        disposeLogger = logger;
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
        const configChangedRef: {
          current?: (args: { strategyQualifiedId: string }) => Promise<void>;
        } = {};

        const db = database;
        // Home's "without alert route" coverage gap.
        env
          .getExtensionPoint(triageCoverageGapExtensionPoint)
          .register(createNoAlertRouteCoverageGap({ db }));
        // The public origin (BASE_URL): OAuth returns, the channel sign-in
        // callback and client metadata are reached by browsers and providers.
        const baseUrl = publicBaseUrl({ env: process.env });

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
        deliveryReports = createDeliveryReports({
          database: db,
          logger,
          getHookSink: () => dispatchHookSinkRef.current,
        });
        directAcknowledge = createDirectAcknowledge({
          interactions: interactionStore,
          acknowledgeActions,
          rpcClientAsUser,
          logger,
        });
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
              void signalService.sendToUser({
                signal: NOTIFICATION_RECEIVED,
                userId,
                payload: {
                  id: row.id,
                  title,
                  body,
                  importance: "info",
                },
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
          handler: async ({ data: { strategyId } }) => {
            const result = await identity.syncDirectory({ strategyId });
            logger.debug(
              `[identity] Synced ${strategyId}: ${result.skipped ?? `${result.suggested} suggested, ${result.paused} paused, ${result.resumed} resumed`}`,
            );
          },
        });
        const enqueueIdentitySync = async ({ strategyId }: { strategyId: string }) => {
          await identitySync.enqueue({
            data: { strategyId },
            jobId: identitySyncJobId({ strategyId, at: new Date() }),
          });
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
        rpc.registerHttpHandler({
          handler: createIdentityCallbackHandler({
            identity,
            frontendBaseUrl: () => getBaseUrl() ?? baseUrl,
            getRequestUserId: createLinkingUserReader({ auth }),
            logger,
          }),
          path: "/identity",
        }
        );

        // A retryable channel failure is sent again from the queue, on any pod.
        const deliveryRetry = env.registerWorker({
          ...deliveryRetryWorker,
          payload: DeliveryRetryPayloadSchema,
          handler: async ({ data }) => {
            await (data.kind === "user"
              ? externalDelivery.retryDelivery({ data })
              : teamChannels.retryDelivery({ data }));
          },
        });
        const enqueueRetry: EnqueueDeliveryRetry = async ({ data, delaySeconds }) => {
          try {
            await deliveryRetry.enqueue({
              data,
              startDelay: delaySeconds,
              jobId: deliveryRetryJobId({ data }),
            });
          } catch (error) {
            logger.error(
              `[external-delivery] Could not queue a retry: ${extractErrorMessage(error)}`,
            );
          }
        };
        const externalDelivery = createExternalDelivery({
          enqueueRetry,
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
          enqueueRetry,
        });
        env
          .getExtensionPoint(aiToolExtensionPoint)
          .register(createProposeTeamChannelTool({ teamChannels }));

        const fanOutResume: { current?: () => Promise<unknown> } = {};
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
          getConfigChangedSink: () => configChangedRef.current,
          getAudienceSinks: () => audienceRegistry.list(),
          getResourceAccessResolver: (targetTypeId) =>
            resourceAccessRegistry.get(targetTypeId),
          scheduleStore,
          digestStore,
          threadStore,
          interactionStore,
          acknowledgeActions,
          externalDelivery,
          bindFanOutResume: ({ resume }) => {
            fanOutResume.current = resume;
          },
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
        env.registerSettings({ definition: retentionSettings });
        rpc.registerRouter({ router, contract: notificationContract, legacyApi });

        // Buttons on chat messages call back here:
        // POST /api/notification/interactions/<strategyQualifiedId>. Each
        // strategy verifies its platform's signature; the platform maps the
        // clicker to a linked user and runs the action AS that user.
        rpc.registerHttpHandler({
          handler: createInteractionsHandler({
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
          path: "/interactions",
          maxBodyBytes: MAX_INTERACTION_BODY_BYTES,
        }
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

        // A send outside the app that a crash or a database error interrupted
        // is finished by whichever pod gets this tick. See `fan-out.ts`.
        env.registerJob({
          ...fanOutResumeJob,
          run: async () => {
            await fanOutResume.current?.();
          },
        });

        // Digest flush: every minute ONE pod (competing consumers) claims the
        // due held notifications and delivers one digest per (user, channel).
        // Claims are row locks in Postgres, so even overlapping ticks never
        // deliver an item twice. See `flushDueDigests`.
        env.registerJob({
          ...digestFlushJob,
          run: async ({ logger: jobLogger }) => {
            const flushed = await flushDueDigests({
              store: digestStore,
              deliver: routeDigestDelivery({
                person: (args) => externalDelivery.deliverDigest(args),
                teamChannel: (args) => teamChannels.deliverDigest(args),
              }),
              logger,
              now: () => new Date(),
              claimToken: randomUUID(),
            });
            if (flushed.claimed > 0) {
              jobLogger.debug(
                `flushed ${flushed.digestsDelivered} digest(s), dropped ${flushed.digestsDropped}, failed ${flushed.digestsFailed}`,
              );
            }
            const now = new Date();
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
          getRequestUserId: createLinkingUserReader({ auth }),
        });
        rpc.registerHttpHandler({ handler: oauthHandler, path: "/oauth" });

        // Settings > Personal > Notification settings and Settings > Notification routing
        // (palette results + command.findSettings, gated by the descriptors),
        // plus the "Notification settings" navigation command.
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: {
            pages: [notificationsSettingsPage, notificationRoutingSettingsPage],
          },
          commands: [
            {
              id: "settings",
              label: "Notification settings",
              subtitle: "Manage notification channels and subscriptions",
              icon: "Bell",
              route: resolveRoute(notificationRoutes.routes.settings),
            },
          ],
        });

        logger.debug("✅ Notification Backend initialized.");
        return {
          strategyService,
          dispatchHookSinkRef,
          configChangedRef,
          teamChannels,
          identity,
          enqueueIdentitySync,
        };
      },
      afterPluginsReady: async ({
        database,
        advisoryLock,
        logger,
        onHook,
        emitHook,
        initResult: {
          strategyService,
          dispatchHookSinkRef,
          configChangedRef,
          teamChannels,
          identity,
          enqueueIdentitySync,
        },
      }) => {
        const db = database;

        // Every channel is registered now. In the background: reading every
        // person's settings must not hold up the start.
        void runUpgradeStep({
          name: "Encrypting the stored channel settings",
          logger,
          run: () => strategyService.healStoredConfigs({ advisoryLock, logger }),
        });
        void runUpgradeStep({
          name: "Encrypting the stored team channel addresses",
          logger,
          run: () => teamChannels.healStoredAddresses({ advisoryLock }),
        });

        // A deleted team takes its channels and follows with it. One pod
        // claims each change (work-queue); auth stays ignorant of the listener.
        onHook({
          hook: authGrantHooks.teamGrantsChanged,
          listener: async (change) => {
            if (change.objectType !== undefined) return;
            await teamChannels.removeDeletedTeams({ teamIds: change.teamIds });
          },
          options: {
            mode: "work-queue",
            workerGroup: "notification-team-channel-cleanup",
            staleAfterSeconds: "never",
          },
        });

        // A saved channel config reaches EVERY pod (broadcast): each tells the
        // channel to drop what it built from the old config.
        configChangedRef.current = ({ strategyQualifiedId }) =>
          emitHook({
            hook: notificationHooks.strategyConfigChanged,
            payload: { strategyQualifiedId },
          });
        onHook({
          hook: notificationHooks.strategyConfigChanged,
          listener: async ({ strategyQualifiedId }) => {
            const strategy = strategyRegistry.getStrategy({
              qualifiedId: strategyQualifiedId,
            });
            if (!strategy?.onConfigChanged) return;
            const config = await strategyService.getStrategyConfig({ strategy });
            if (config === undefined) return;
            try {
              await strategy.onConfigChanged({ config, logger });
            } catch (error) {
              logger.error(
                `Notification strategy ${strategyQualifiedId} failed to handle its config change: ${extractErrorMessage(error)}`,
              );
            }
          },
          options: { mode: "broadcast" },
        });

        // Populate the late-bound dispatch hook sink. After this
        // point every external delivery attempt also fires the
        // matching automation trigger.
        dispatchHookSinkRef.current = {
          onDelivered: (event) =>
            emitHook({ hook: notificationHooks.delivered, payload: event }),
          onFailed: (event) =>
            emitHook({ hook: notificationHooks.failed, payload: event }),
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
            await emitHook({
              hook: coreHooks.accessRulesRegistered,
              payload: {
                pluginId: ownerPluginId,
                accessRules,
              },
            });
          }
        }

        // Subscribe to user deletion to clean up notifications and subscriptions
        env.onUserDeleted({
          handler: async ({ userId }) => {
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
        }
        );

        // Persist the follow targets and alert types plugins declared, once
        // every plugin is ready (targets first, so alert types can name them).
        onHook({
          hook: coreHooks.pluginsReady,
          listener: async () => {
            await runUpgradeStep({
              name: "Saving follow targets and turning subscriptions into follows",
              logger,
              run: () =>
                follows.flush({
              logger,
              persist: {
                target: (record) => persistTarget({ database: db, record }),
                alertType: async (record) => {
                  const { migratedFollows } = await persistAlertType({
                    db,
                    record,
                  });
                  if (migratedFollows > 0) {
                    logger.info(
                      `Turned ${migratedFollows} subscriptions into follows of ${record.alertTypeId}`,
                    );
                  }
                },
              },
                }),
            });
          },
          options: { mode: "instance-local" },
        });

        // Upgrade: keep the addresses people saved in the old per-user
        // settings (no outside calls), then queue the one-time check against
        // each channel's directory. Both are idempotent, so N pods booting is
        // harmless; the sync job dedupes per channel and minute.
        for (const strategy of identity.personalStrategies()) {
          await runUpgradeStep({
            name: `Keeping the saved addresses of ${strategy.qualifiedId}`,
            logger,
            run: async () => {
            await identity.ensureLegacyImported(strategy);
            if (strategy.personal.directory) {
              await enqueueIdentitySync({ strategyId: strategy.qualifiedId });
            }
            },
          });
        }

        logger.debug("✅ Notification Backend afterPluginsReady complete.");
      },
    });
  },
});
