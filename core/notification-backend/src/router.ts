import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { type ErasedNotificationSendContext, type NotificationPayload, type NotificationStrategyRegistry, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import { describeAttempts, summarizeAttemptCounts } from "./delivery-attempts";
import { ORPCError } from "@orpc/server";
import { and, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import {
  type RpcContext,
  type RealUser,
  type ConfigService,
  type RpcClient,
  signOAuthState,
  implementContract,
  notFound,
  type VerificationService,
  redactConfigSecrets,
  storedSecretFieldsOf,
} from "@checkstack/backend-api";
import {
  CHAT_LINK_PURPOSE,
  CHAT_LINK_TTL_MS,
  clickerPrincipalFromParam,
  parseChatLinkContext,
} from "./chat-link";
import { isChannelConfigured, loadDeliveryStates } from "./channel-state";
import { notificationOAuthStatePurpose } from "./oauth-callback-handler";
import {
  notificationContract,
  type ChatLinkRequest,
  type ClaimChatLinkResult,
  type ConfirmChatLinkResult,
  type DeliverySchedule,
  NOTIFICATION_RECEIVED,
  NOTIFICATION_READ,
  notificationRoutes,
  qualifyNotificationUrls,
  FOLLOW_EVERYTHING,
  refKey,
  fillLinkTemplate,
  bodyWithTimes,
  type FollowSubject,
  type NotificationDetails,
} from "@checkstack/notification-common";
import {
  resolveOptionalText,
  resolveRoute,
  resolveText,
  toJsonSchema,
  type Logger,
  type Versioned,
} from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { createTeamChannelService, type TeamChannelService } from "./team-channels";
import { createTeamChannelHandlers } from "./team-channel-router";
import type { SignalService } from "@checkstack/signal-common";
import type { NotificationCache } from "./cache";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import {
  getUserNotifications,
  getUserNotificationThreads,
  deleteNotificationThread,
  getUnreadCount,
  markAsRead,
  deleteNotification,
} from "./service";
import {
  computeFollowStates,
  filterFollowRecipientsByReadAccess,
  filterByAlertTypeRules,
  invalidAlertTypeIds,
  loadAlertTypeSummaries,
  loadFollowGraph,
  loadLabels,
  persistAlertType,
  resolveFollowRecipients,
  AlertTypeTargetNotRegisteredError,
} from "./follow-engine";
import {
  configOrDefaults,
  createStrategyService,
  type StrategyService,
} from "./strategy-service";
import { readPrincipalOf } from "./resource-access";
import {
  filterReadableByResolver,
  principalKey,
  type NotificationAudienceSink,
  type NotificationReadPrincipal,
  type NotificationResourceAccessResolver,
} from "@checkstack/notification-backend-api";

/** The resource keys (of one target) a single principal may read. */
async function readableResourceKeysFor({
  principal,
  targetTypeId,
  resolver,
  resourceKeys,
}: {
  principal: NotificationReadPrincipal;
  targetTypeId: string;
  resolver: NotificationResourceAccessResolver;
  resourceKeys: string[];
}): Promise<Set<string>> {
  if (resourceKeys.length === 0) return new Set();
  try {
    const result = await filterReadableByResolver({
      resolver,
      targetTypeId,
      principals: [principal],
      resourceKeys,
    });
    return result.get(principalKey(principal)) ?? new Set();
  } catch {
    // Fail closed, like every other access check.
    return new Set();
  }
}
import { resolveStrategyUserConfig } from "./resolve-user-config";
import { resolveContact } from "./resolve-contact";
import { publicBaseUrl } from "./public-base-url";
import { buildTestNotification, testStrategyDraft } from "./strategy-test";
import { createIdentityHandlers } from "./identity-router";
import type { IdentityService } from "./identity-service";
import {
  createExternalDelivery,
  type ExternalDelivery,
  type PreparedStrategyConfig,
} from "./external-delivery";
import {
  channelPrefsFor,
  createDigestStore,
  createScheduleStore,
  createThreadStore,
  scheduleForUser,
  type DigestStore,
  type ScheduleStore,
  type ThreadStore,
} from "./delivery-stores";
import {
  createInteractionStore,
  type InteractionStore,
} from "./interaction-stores";
import {
  createAcknowledgeActionRegistry,
  type AcknowledgeActionRegistry,
} from "./acknowledge-actions";
import {
  AudienceSinkDeliveryError,
  createAudienceDispatchClaims,
  deliverToAudienceSinksOnce,
  type AudienceDispatchClaims,
} from "./audience-dispatch";
import { extractErrorMessage } from "@checkstack/common";
import { createNotifyUsers } from "./notify-users";
import { z } from "zod";

// Every strategy / layout config schema is an object; the contract returns the
// redacted value as a generic record.
const ConfigRecordSchema = z.record(z.string(), z.unknown());

/** A redacted strategy or layout config in the contract's record shape. */
function toConfigRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  const parsed = ConfigRecordSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** A stored settings object without its secrets, in the contract's record shape. */
function redactedSettings({
  schema,
  stored,
}: {
  schema: Versioned<unknown>;
  stored: unknown;
}): Record<string, unknown> | undefined {
  const record = toConfigRecord(stored);
  if (record === undefined) return undefined;
  return toConfigRecord(redactConfigSecrets({ schema: schema.schema, data: record }));
}

/**
 * Look up a target type and ensure the calling plugin owns it.
 * Centralizes the ownership check used by every target-mutating RPC.
 */
async function assertTargetOwnedBy(opts: {
  db: SafeDatabase<typeof schema>;
  targetTypeId: string;
  callerPluginId: string;
}): Promise<typeof schema.notificationTargets.$inferSelect> {
  const [target] = await opts.db
    .select()
    .from(schema.notificationTargets)
    .where(eq(schema.notificationTargets.targetTypeId, opts.targetTypeId))
    .limit(1);
  if (!target) {
    throw notFound({
      what: "Notification target",
      message: `Notification target ${opts.targetTypeId} is not registered`,
    });
  }
  if (target.ownerPlugin !== opts.callerPluginId) {
    throw new ORPCError("FORBIDDEN", {
      message: `Plugin ${opts.callerPluginId} cannot mutate target ${opts.targetTypeId} (owned by ${target.ownerPlugin})`,
    });
  }
  return target;
}

/**
 * Creates the notification router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */
export interface NotificationRouterDeps {
  database: SafeDatabase<typeof schema>;
  configService: ConfigService;
  signalService: SignalService;
  strategyRegistry: NotificationStrategyRegistry;
  rpcApi: RpcClient;
  logger: Logger;
  cache: NotificationCache;
  /**
   * Late-bound: returns the dispatch hook sink (delivered/failed
   * automation triggers). `init()` wires this with a closure on a
   * mutable container; `afterPluginsReady()` populates the container
   * once `emitHook` is available. Until then — and on stripped-down
   * test setups — the getter returns `undefined` and hook firing is
   * skipped without affecting persisted delivery attempts.
   */
  getDispatchHookSink?: () =>
    | import("./delivery-attempts").DispatchAttemptHookSink
    | undefined;
  /**
   * Late-bound like {@link getDispatchHookSink}: announces a saved channel
   * config to every pod (broadcast hook), so each one tells the channel to
   * drop what it cached from the old config.
   */
  getConfigChangedSink?: () =>
    | ((args: { strategyQualifiedId: string }) => Promise<void>)
    | undefined;
  /**
   * External-audience sinks (e.g. status-page email subscribers). Read lazily so
   * a plugin can contribute a sink after this router is built. Invoked ONCE per
   * `notifyFollowers`, fire-and-forget, alongside the auth-user fan-out.
   */
  getAudienceSinks?: () => NotificationAudienceSink[];
  /**
   * Read-access resolver for a notification target type, contributed by the
   * target's owning plugin (see `notificationResourceAccessExtensionPoint`).
   * Read lazily so a resolver registered after the router is built applies.
   * Targets without one keep the previous (unfiltered) behavior.
   */
  getResourceAccessResolver?: (
    targetTypeId: string,
  ) => NotificationResourceAccessResolver | undefined;
  /**
   * Stores and registries behind quiet hours, digests, threads and buttons.
   * Each defaults to its Postgres implementation over `database`; `index.ts`
   * passes its own instances so the digest flush job shares them.
   */
  scheduleStore?: ScheduleStore;
  digestStore?: DigestStore;
  threadStore?: ThreadStore;
  interactionStore?: InteractionStore;
  acknowledgeActions?: AcknowledgeActionRegistry;
  /** Once-per-key claims of the external-audience fan-out. */
  audienceClaims?: AudienceDispatchClaims;
  /** Platform verification codes (chat-account linking). */
  verification: VerificationService;
  /** Prebuilt delivery orchestration (index.ts shares it with the flush job). */
  externalDelivery?: ExternalDelivery;
  /** Team channels (index.ts shares it with the prune job and hook listener). */
  teamChannels?: TeamChannelService;
  /** Personal channel identities (absent only in stripped-down tests). */
  identity?: IdentityService;
  /** Queue a directory sync of one personal channel. */
  enqueueIdentitySync?: (args: { strategyId: string }) => Promise<void>;
}

function toInboxNotification(
  n: Awaited<
    ReturnType<typeof getUserNotificationThreads>
  >["threads"][number]["members"][number],
) {
  return {
    id: n.id,
    userId: n.userId,
    title: n.title,
    body: n.body,
    action: n.action ?? undefined,
    importance: n.importance as "info" | "warning" | "critical",
    isRead: n.isRead,
    collapseKey: n.collapseKey ?? undefined,
    subjects: n.subjects ?? undefined,
    details: n.details ?? undefined,
    createdAt: n.createdAt,
  };
}

export const createNotificationRouter = ({
  database,
  configService,
  signalService,
  strategyRegistry,
  rpcApi,
  logger,
  cache,
  getDispatchHookSink = () => {
    return;
  },
  getConfigChangedSink = () => {
    return;
  },
  getAudienceSinks = () => [],
  getResourceAccessResolver = () => {
    return;
  },
  scheduleStore = createScheduleStore({ db: database }),
  digestStore = createDigestStore({ db: database }),
  threadStore = createThreadStore({ db: database }),
  interactionStore = createInteractionStore({ db: database }),
  acknowledgeActions = createAcknowledgeActionRegistry(),
  audienceClaims = createAudienceDispatchClaims({ db: database }),
  externalDelivery,
  verification,
  teamChannels: providedTeamChannels,
  identity,
  enqueueIdentitySync,
}: NotificationRouterDeps) => {
  /**
   * The address a strategy delivers to for one user: a proven personal
   * identity for `identity` channels, otherwise the stored contact settings.
   */
  const contactOf = async ({
    strategy,
    userId,
    userEmail,
    userPreference,
  }: {
    strategy: RegisteredNotificationStrategy;
    userId: string;
    userEmail: string | undefined;
    userPreference: Parameters<typeof resolveContact>[0]["userPreference"];
  }): Promise<string | undefined> => {
    if (strategy.contactResolution.type === "identity") {
      const contacts = await identity?.contactsFor({ strategy, userIds: [userId] });
      return contacts?.get(userId);
    }
    return resolveContact({ strategy, userId, userEmail, userPreference });
  };

  const logAccessResolverError = (error: unknown) => {
    logger.error(
      `[notification] resource access resolver failed (failing closed): ${extractErrorMessage(error)}`,
    );
  };

  /**
   * Whether a request caller may read one resource. Services and ungoverned
   * target types may; otherwise the owning plugin's resolver decides.
   */
  const callerCanRead = async ({
    user,
    targetTypeId,
    resourceKey,
  }: {
    user: RpcContext["user"];
    targetTypeId: string;
    resourceKey: string;
  }): Promise<boolean> => {
    const principal = readPrincipalOf(user);
    if (principal === "service") return true;
    if (!principal) return false;
    const resolver = getResourceAccessResolver(targetTypeId);
    if (!resolver) return true;
    const readable = await readableResourceKeysFor({
      principal,
      targetTypeId,
      resolver,
      resourceKeys: [resourceKey],
    });
    return readable.has(resourceKey);
  };

  // Create strategy service for config management
  const strategyService: StrategyService = createStrategyService({
    db: database,
    configService,
    strategyRegistry,
  });

  const delivery: ExternalDelivery =
    externalDelivery ??
    createExternalDelivery({
      database,
      logger,
      strategyRegistry,
      strategyService,
      rpcApi,
      schedule: scheduleStore,
      digests: digestStore,
      threads: threadStore,
      interactions: interactionStore,
      acknowledgeActions,
      getDispatchHookSink,
      getBaseUrl: () => process.env.BASE_URL,
      ...(identity ? { identityContacts: identity.contactsFor } : {}),
    });

  type RegisteredStrategy = ReturnType<
    NotificationStrategyRegistry["getStrategies"]
  >[number];

  /**
   * Preload the RECIPIENT-INDEPENDENT strategy config (meta enabled flag,
   * strategy config, layout config) ONCE per strategy. None of these three
   * reads depends on the recipient, so hoisting them out of the per-recipient
   * dispatch loop turns `R × S × 3` config SELECTs into `S × 3` (fetched once
   * here and reused for every recipient). Only strategies that are BOTH
   * enabled AND configured are returned — those are the only ones the
   * per-recipient loop can dispatch to, so a disabled/unconfigured strategy is
   * skipped once here instead of re-checked for every recipient.
   *
   * NOTE: these reads go through `strategyService` -> `ConfigService`, which
   * owns its own scoped-db connection and exposes no transaction handle, so
   * they cannot be threaded through a single `withScopedTransaction` here.
   * Hoisting them out of the per-recipient loop is the batching win.
   */
  const preloadStrategyConfigs = async (
    strategies: ReadonlyArray<RegisteredStrategy>,
  ): Promise<Map<string, PreparedStrategyConfig>> => {
    const byStrategyId = new Map<string, PreparedStrategyConfig>();
    const settings = await strategyService.getStrategySettings({ strategies });
    for (const strategy of strategies) {
      const stored = settings.get(strategy.qualifiedId);
      if (!stored?.meta.enabled) {
        logger.debug(
          `[external-delivery] Strategy ${strategy.qualifiedId} is disabled, skipping`,
        );
        continue;
      }

      const strategyConfig = configOrDefaults({
        schema: strategy.config,
        stored: stored.config,
      });
      if (!strategyConfig) {
        logger.debug(
          `[external-delivery] No strategyConfig for ${strategy.qualifiedId}, skipping`,
        );
        continue;
      }

      byStrategyId.set(strategy.qualifiedId, {
        strategyConfig,
        layoutConfig: stored.layoutConfig,
      });
    }
    return byStrategyId;
  };

  const notifyUsers = createNotifyUsers({
    database,
    logger,
    strategyRegistry,
    delivery,
    preloadStrategyConfigs,
    userExists: async ({ userId }) =>
      (await rpcApi.forPlugin(AuthApi).getUserById({ userId })) != null,
    onInApp: async ({ userId, notificationId, title, body, importance }) => {
      await cache.invalidateForUser(userId);
      void signalService.sendToUser({
        signal: NOTIFICATION_RECEIVED,
        userId,
        payload: {
          id: notificationId,
          title,
          body,
          importance,
        },
      });
    },
  });

  /**
   * Fan a `notifyFollowers` out to the registered EXTERNAL-audience sinks
   * (e.g. status-page email subscribers) once per idempotency key (claimed in
   * Postgres, so a retry on any pod is a no-op). A sink failure never affects
   * the auth-user path; instead the resource types of the failed sinks are
   * RETURNED so the caller can retry them (see `finishAudienceSinks`).
   *
   * The event carries only the CONCRETE affected systems; a group-scoped sink
   * expands catalog groups against its own live source at send time. The
   * platform never expands groups here (that would be a second, drift-prone copy
   * of catalog membership alongside the widget's live `getGroups`).
   */
  const dispatchToAudienceSinks = async ({
    ownerPlugin,
    input,
  }: {
    ownerPlugin: string;
    input: {
      title: string;
      body: string;
      /** What these readers get instead of `body`; null = they are not told. */
      externalBody?: string | null;
      details?: NotificationDetails;
      importance?: "info" | "warning" | "critical";
      about: Array<{ targetTypeId: string; resourceKey: string; parents?: Array<{ targetTypeId: string; resourceKey: string }> }>;
      subjects?: NotificationPayload["subjects"];
      action?: { label: string; url: string };
      originEnvironmentId?: string;
      /** A retried dispatch with the same key reaches no sink twice. */
      idempotencyKey?: string;
    };
  }): Promise<string[]> => {
    const body =
      input.externalBody === undefined ? input.body : input.externalBody;
    if (body === null) return [];
    const sinks = getAudienceSinks();
    if (sinks.length === 0) return [];
    // Each sink is scoped by its own resource type; the dispatcher narrows the
    // subjects / about resources to it, so this platform names no domain type.
    const event = {
      title: input.title,
      // Readers outside the app have no saved time zone.
      body: bodyWithTimes({
        body,
        details: input.details,
        timeZone: "UTC",
        now: new Date(),
      }),
      importance: input.importance ?? ("info" as const),
      sourcePluginId: ownerPlugin,
      ...(input.originEnvironmentId
        ? { originEnvironmentId: input.originEnvironmentId }
        : {}),
      ...(input.action?.url ? { link: input.action.url } : {}),
    };
    const { failed } = await deliverToAudienceSinksOnce({
      sinks,
      event,
      affected: { subjects: input.subjects, about: input.about },
      idempotencyKey: input.idempotencyKey,
      claims: audienceClaims,
      logger,
    });
    return failed;
  };

  /**
   * The signed-in user's schedule as the contract shapes it: quiet hours plus
   * one row per ENABLED delivery channel (a channel the admin has not enabled
   * cannot deliver, so it has no schedule to edit).
   */
  const loadMySchedule = async ({
    userId,
  }: {
    userId: string;
  }): Promise<DeliverySchedule> => {
    const registered = strategyRegistry.getStrategies();
    const [schedules, pending, metas] = await Promise.all([
      scheduleStore.loadForUsers({ userIds: [userId] }),
      digestStore.countPending({ userId }),
      strategyService.getStrategyMetas({
        strategyIds: registered.map((strategy) => strategy.qualifiedId),
      }),
    ]);
    const strategies = registered.map((strategy) => ({
      strategy,
      meta: metas.get(strategy.qualifiedId) ?? { enabled: false },
    }));
    const mine = scheduleForUser({ schedules, userId });
    const pendingBy = new Map(
      pending.map((p) => [p.strategyQualifiedId, p.count]),
    );
    return {
      quietHours: {
        enabled: mine.quiet.quietHoursEnabled,
        timeZone: mine.quiet.timeZone,
        start: mine.quiet.quietStart,
        end: mine.quiet.quietEnd,
        criticalBypass: mine.quiet.criticalBypass,
      },
      channels: strategies
        .filter(({ meta }) => meta.enabled)
        .map(({ strategy }) => {
          const prefs = channelPrefsFor({
            schedule: mine,
            strategyQualifiedId: strategy.qualifiedId,
          });
          return {
            strategyId: strategy.qualifiedId,
            displayName: resolveText(strategy.label),
            mode: prefs.mode,
            dailyAt: prefs.dailyAt,
            respectQuietHours: prefs.respectQuietHours,
            pendingCount: pendingBy.get(strategy.qualifiedId) ?? 0,
          };
        }),
    };
  };

  const teamChannels =
    providedTeamChannels ??
    createTeamChannelService({
      database,
      logger,
      strategyRegistry,
      strategyService,
      configService,
      authClient: rpcApi.forPlugin(AuthApi),
      verification,
      cacheScope: cache.scope,
      getResourceAccessResolver,
      digests: digestStore,
      interactions: interactionStore,
      acknowledgeActions,
      buildDigest: (args) => delivery.buildDigest(args),
    });

  /**
   * Team channel fan-out of one followed notification. Runs on its own (the
   * person fan-out may have no recipients) and never fails the dispatch.
   */
  const dispatchToTeamChannels = async ({
    alertType,
    input,
  }: {
    alertType: typeof schema.alertTypes.$inferSelect;
    input: {
      alertTypeId: string;
      about: FollowSubject[];
      importance?: "info" | "warning" | "critical";
      originEnvironmentId?: string;
      idempotencyKey?: string;
      title: string;
      body?: string;
      details?: NotificationDetails;
      action?: { label: string; url: string };
      subjects: NotificationPayload["subjects"];
      collapseKey?: string;
      thread?: { event: "start" | "update" | "resolve" };
      fields?: NotificationPayload["fields"];
      imageUrl?: string;
      acknowledge?: { actionId: string; params: Record<string, unknown> };
    };
  }): Promise<void> => {
    try {
      const { action: qualifiedAction, subjects: qualifiedSubjects } =
        qualifyNotificationUrls({
          baseUrl: process.env.BASE_URL,
          action: input.action,
          subjects: input.subjects,
        });
      await teamChannels.dispatch({
        alertTypeId: input.alertTypeId,
        readRuleIds: alertType.readRuleIds,
        about: input.about,
        importance: input.importance ?? "info",
        environmentId: input.originEnvironmentId ?? null,
        idempotencyKey: input.idempotencyKey,
        details: input.details,
        payload: {
          title: input.title,
          body: input.body,
          importance: input.importance ?? "info",
          action: qualifiedAction,
          subjects: qualifiedSubjects,
          fields: input.fields,
          imageUrl: input.imageUrl,
          source: alertType.displayTitle,
          timestamp: new Date().toISOString(),
          type: "notification",
          // Channels with topics (Backstage) group a team's alerts by type.
          alertType: input.alertTypeId,
        },
        thread:
          input.thread && input.collapseKey
            ? { key: input.collapseKey, event: input.thread.event }
            : undefined,
        acknowledge: input.acknowledge,
      });
    } catch (error) {
      logger.error(
        `[team-channels] Fan-out of ${input.alertTypeId} failed: ${extractErrorMessage(error)}`,
      );
    }
  };

  // Create contract implementer with context type AND auto auth middleware
  const os = implementContract(notificationContract);

  return os.router({
    ...createTeamChannelHandlers({
      os,
      database,
      teamChannels,
      authClient: rpcApi.forPlugin(AuthApi),
      getResourceAccessResolver,
      onAccessError: logAccessResolverError,
    }),

    // ==========================================================================
    // USER NOTIFICATION ENDPOINTS
    // Contract meta: userType: "user", accessRules: [notificationRead]
    // ==========================================================================

    getNotifications: os.getNotifications.handler(
      async ({ input, context }) => {
        // context.user is guaranteed to be RealUser by contract meta + autoAuthMiddleware
        const userId = (context.user as RealUser).id;

        return cache.wrapNotifications(userId, input, async () => {
          const result = await getUserNotifications(database, userId, {
            limit: input.limit,
            offset: input.offset,
            unreadOnly: input.unreadOnly,
          });

          return {
            items: result.notifications.map((n) => toInboxNotification(n)),
            total: result.total,
            limit: input.limit,
            offset: input.offset,
          };
        });
      }
    ),

    getNotificationThreads: os.getNotificationThreads.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        return cache.wrapNotifications(
          userId,
          { kind: "threads", ...input },
          async () => {
            const result = await getUserNotificationThreads(database, userId, {
              limit: input.limit,
              offset: input.offset,
              unreadOnly: input.unreadOnly,
            });
            return {
              items: result.threads.map((t) => {
                const notifications = t.members.map((m) => toInboxNotification(m));
                return {
                  key: t.key,
                  representative: notifications[0]!,
                  count: t.count,
                  unreadCount: t.unreadCount,
                  notifications,
                };
              }),
              total: result.total,
              limit: input.limit,
              offset: input.offset,
            };
          },
        );
      },
    ),

    getUnreadCount: os.getUnreadCount.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;
      return cache.wrapUnread(userId, async () => {
        const count = await getUnreadCount(database, userId);
        return { count };
      });
    }),

    markAsRead: os.markAsRead.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      await markAsRead(database, userId, input.id, input.threadKey);

      // Mutation invariant: db.write → cache.invalidate (await) → signal.
      await cache.invalidateForUser(userId);

      // Send signal to update NotificationBell in realtime
      void signalService.sendToUser({
        signal: NOTIFICATION_READ,
        userId,
        payload: {
          notificationId: input.id,
        },
      });
    }),

    deleteNotification: os.deleteNotification.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        await deleteNotification(database, userId, input.id);
        await cache.invalidateForUser(userId);
      }
    ),

    deleteNotificationThread: os.deleteNotificationThread.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        await deleteNotificationThread(database, userId, input.threadKey);
        await cache.invalidateForUser(userId);
        void signalService.sendToUser({
          signal: NOTIFICATION_READ,
          userId,
          payload: {},
        });
      },
    ),

    // ==========================================================================
    // GROUP & SUBSCRIPTION ENDPOINTS
    // ==========================================================================

    listAlertTypes: os.listAlertTypes.handler(async () =>
      loadAlertTypeSummaries({ db: database }),
    ),

    getFollowStates: os.getFollowStates.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      const alertTypes = await loadAlertTypeSummaries({ db: database });
      return computeFollowStates({
        db: database,
        userId,
        items: input.items,
        alertTypes,
      });
    }),

    setFollow: os.setFollow.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      const everything =
        input.targetTypeId === FOLLOW_EVERYTHING.targetTypeId &&
        input.resourceKey === FOLLOW_EVERYTHING.resourceKey;
      if (!everything) {
        const [target] = await database
          .select({ id: schema.notificationTargets.targetTypeId })
          .from(schema.notificationTargets)
          .where(eq(schema.notificationTargets.targetTypeId, input.targetTypeId))
          .limit(1);
        const readable =
          target !== undefined &&
          (await callerCanRead({
            user: context.user,
            targetTypeId: input.targetTypeId,
            resourceKey: input.resourceKey,
          }));
        if (!readable) {
          throw notFound({
            what: "Resource",
            message: `Resource ${input.targetTypeId}/${input.resourceKey} does not exist`,
          });
        }
      }
      const invalid = invalidAlertTypeIds({
        alertTypeIds: input.setting.alertTypeIds,
        targetTypeId: input.targetTypeId,
        summaries: await loadAlertTypeSummaries({ db: database }),
      });
      if (invalid.length > 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: `These alert types cannot be followed on ${input.targetTypeId}: ${invalid.join(", ")}`,
        });
      }
      const values = {
        mode: input.setting.mode,
        alertTypeIds:
          input.setting.alertTypeIds === null
            ? null
            : [...new Set(input.setting.alertTypeIds)],
        minImportance: input.setting.minImportance,
        environmentIds:
          input.setting.environmentIds === null || input.setting.environmentIds === undefined
            ? null
            : [...new Set(input.setting.environmentIds)],
        includeUnscoped: input.setting.includeUnscoped ?? true,
        label: input.label ?? null,
        updatedAt: new Date(),
      };
      await database
        .insert(schema.notificationFollows)
        .values({
          userId,
          targetTypeId: input.targetTypeId,
          resourceKey: input.resourceKey,
          ...values,
        })
        .onConflictDoUpdate({
          target: [
            schema.notificationFollows.userId,
            schema.notificationFollows.targetTypeId,
            schema.notificationFollows.resourceKey,
          ],
          set: input.label === undefined ? { ...values, label: undefined } : values,
        });
    }),

    unfollow: os.unfollow.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      await database
        .delete(schema.notificationFollows)
        .where(
          and(
            eq(schema.notificationFollows.userId, userId),
            eq(schema.notificationFollows.targetTypeId, input.targetTypeId),
            eq(schema.notificationFollows.resourceKey, input.resourceKey),
          ),
        );
    }),

    listMyFollows: os.listMyFollows.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;
      const rows = await database
        .select()
        .from(schema.notificationFollows)
        .where(eq(schema.notificationFollows.userId, userId))
        .orderBy(desc(schema.notificationFollows.updatedAt));
      const [labels, targets] = await Promise.all([
        loadLabels({ db: database, nodes: rows }),
        database
          .select({
            targetTypeId: schema.notificationTargets.targetTypeId,
            resourceKind: schema.notificationTargets.resourceKind,
            linkTemplate: schema.notificationTargets.linkTemplate,
          })
          .from(schema.notificationTargets),
      ]);
      const kindOf = new Map(targets.map((t) => [t.targetTypeId, t.resourceKind]));
      const linkOf = new Map(targets.map((t) => [t.targetTypeId, t.linkTemplate]));
      return rows.map((row) => ({
        targetTypeId: row.targetTypeId,
        resourceKey: row.resourceKey,
        mode: row.mode,
        alertTypeIds: row.alertTypeIds,
        minImportance: row.minImportance,
        environmentIds: row.environmentIds,
        includeUnscoped: row.includeUnscoped,
        label:
          labels.get(refKey(row)) ?? row.label ?? row.resourceKey,
        targetLabel:
          row.targetTypeId === FOLLOW_EVERYTHING.targetTypeId
            ? "Everything"
            : (kindOf.get(row.targetTypeId) ?? row.targetTypeId),
        ...followHref({ template: linkOf.get(row.targetTypeId), resourceKey: row.resourceKey }),
        updatedAt: row.updatedAt,
      }));
    }),

    // ==========================================================================
    // ADMIN ENDPOINTS
    // Contract meta: userType: "user", accessRules: [notificationAdmin]
    // The retention settings are served by the platform (`retentionSettings`).
    // ==========================================================================

    /**
     * Read-only admin endpoint listing recent per-channel delivery
     * attempts. Fixed shape: paginated newest-first. Filters (notification,
     * channel, status, time range) are applied in SQL BEFORE paging, so
     * `total` and every page are exact; there is no user-supplied SQL or
     * order-by.
     */
    getDeliveryAttempts: os.getDeliveryAttempts.handler(async ({ input }) => {
      const attempts = schema.notificationDeliveryAttempts;
      const conditions = [
        input.notificationId
          ? eq(attempts.notificationId, input.notificationId)
          : undefined,
        input.strategyQualifiedId
          ? eq(attempts.strategyQualifiedId, input.strategyQualifiedId)
          : undefined,
        input.status ? eq(attempts.status, input.status) : undefined,
        input.from ? gte(attempts.attemptedAt, input.from) : undefined,
        input.to ? lt(attempts.attemptedAt, input.to) : undefined,
      ].filter((c) => c !== undefined);
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const rowsQuery = database
        .select()
        .from(attempts)
        .orderBy(desc(attempts.attemptedAt))
        .limit(input.limit)
        .offset(input.offset);
      // One grouped count gives the exact total AND the per-outcome split
      // across every page (not just the visible one).
      const countsQuery = database
        .select({ status: attempts.status, value: count() })
        .from(attempts);

      const [rows, countRows] = await Promise.all([
        whereClause ? rowsQuery.where(whereClause) : rowsQuery,
        (whereClause ? countsQuery.where(whereClause) : countsQuery).groupBy(
          attempts.status,
        ),
      ]);
      const statusCounts = summarizeAttemptCounts({ rows: countRows });
      const described = await describeAttempts({
        database,
        logger,
        notificationIds: rows.map((row) => row.notificationId),
        getUser: ({ userId }) => rpcApi.forPlugin(AuthApi).getUserById({ userId }),
      });

      return {
        items: rows.map((row) => ({
          id: row.id,
          notificationId: row.notificationId,
          strategyQualifiedId: row.strategyQualifiedId,
          attemptedAt: row.attemptedAt,
          status: row.status,
          errorMessage: row.errorMessage,
          durationMs: row.durationMs,
          recipientName: described.get(row.notificationId)?.recipientName ?? null,
          notificationTitle:
            described.get(row.notificationId)?.notificationTitle ?? null,
        })),
        total: countRows.reduce((sum, row) => sum + Number(row.value), 0),
        statusCounts,
        limit: input.limit,
        offset: input.offset,
      };
    }),

    // ==========================================================================
    // BACKEND-TO-BACKEND TARGETS, RESOURCES AND SUBSCRIPTION SPECS
    // Contract meta: userType: "service"
    // ==========================================================================

    registerNotificationTarget: os.registerNotificationTarget.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };
        if (caller.type !== "service" || !caller.pluginId) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "registerNotificationTarget is only callable from a service",
          });
        }
        if (caller.pluginId !== input.ownerPlugin) {
          throw new ORPCError("FORBIDDEN", {
            message: `Plugin ${caller.pluginId} cannot register a target owned by ${input.ownerPlugin}`,
          });
        }
        await database
          .insert(schema.notificationTargets)
          .values({
            targetTypeId: input.targetTypeId,
            ownerPlugin: input.ownerPlugin,
            resourceKind: input.resourceKind,
            parentTargetTypeId: input.parentTargetTypeId,
          })
          .onConflictDoUpdate({
            target: [schema.notificationTargets.targetTypeId],
            set: {
              ownerPlugin: input.ownerPlugin,
              resourceKind: input.resourceKind,
              parentTargetTypeId: input.parentTargetTypeId,
            },
          });
        return { success: true };
      },
    ),

    listNotificationTargets: os.listNotificationTargets.handler(async () => {
      const rows = await database.select().from(schema.notificationTargets);
      return rows.map((row) => ({
        targetTypeId: row.targetTypeId,
        ownerPlugin: row.ownerPlugin,
        resourceKind: row.resourceKind,
        parentTargetTypeId: row.parentTargetTypeId ?? undefined,
      }));
    }),

    upsertNotificationResource: os.upsertNotificationResource.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };
        if (caller.type !== "service" || !caller.pluginId) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "upsertNotificationResource is only callable from a service",
          });
        }
        await assertTargetOwnedBy({
          db: database,
          targetTypeId: input.targetTypeId,
          callerPluginId: caller.pluginId,
        });

        await database
          .insert(schema.notificationResources)
          .values({
            targetTypeId: input.targetTypeId,
            resourceKey: input.resource.resourceKey,
            displayLabel: input.resource.displayLabel,
          })
          .onConflictDoUpdate({
            target: [
              schema.notificationResources.targetTypeId,
              schema.notificationResources.resourceKey,
            ],
            set: {
              displayLabel: input.resource.displayLabel,
              upsertedAt: new Date(),
            },
          });

        return { success: true };
      },
    ),

    upsertNotificationResources: os.upsertNotificationResources.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };
        if (caller.type !== "service" || !caller.pluginId) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "upsertNotificationResources is only callable from a service",
          });
        }
        await assertTargetOwnedBy({
          db: database,
          targetTypeId: input.targetTypeId,
          callerPluginId: caller.pluginId,
        });
        if (input.resources.length === 0) return { upserted: 0 };

        await database
          .insert(schema.notificationResources)
          .values(
            input.resources.map((r) => ({
              targetTypeId: input.targetTypeId,
              resourceKey: r.resourceKey,
              displayLabel: r.displayLabel,
            })),
          )
          .onConflictDoUpdate({
            target: [
              schema.notificationResources.targetTypeId,
              schema.notificationResources.resourceKey,
            ],
            set: {
              displayLabel: sql`excluded.display_label`,
              upsertedAt: new Date(),
            },
          });

        return { upserted: input.resources.length };
      },
    ),

    removeNotificationResource: os.removeNotificationResource.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };
        if (caller.type !== "service" || !caller.pluginId) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "removeNotificationResource is only callable from a service",
          });
        }
        await assertTargetOwnedBy({
          db: database,
          targetTypeId: input.targetTypeId,
          callerPluginId: caller.pluginId,
        });

        const removedFollows = await database
          .delete(schema.notificationFollows)
          .where(
            and(
              eq(schema.notificationFollows.targetTypeId, input.targetTypeId),
              eq(schema.notificationFollows.resourceKey, input.resourceKey),
            ),
          )
          .returning({ userId: schema.notificationFollows.userId });
        await database
          .delete(schema.notificationResources)
          .where(
            and(
              eq(schema.notificationResources.targetTypeId, input.targetTypeId),
              eq(
                schema.notificationResources.resourceKey,
                input.resourceKey,
              ),
            ),
          );
        await database
          .delete(schema.notificationResourceParents)
          .where(
            and(
              eq(
                schema.notificationResourceParents.childTargetTypeId,
                input.targetTypeId,
              ),
              eq(
                schema.notificationResourceParents.childResourceKey,
                input.resourceKey,
              ),
            ),
          );
        return { removedFollows: removedFollows.length };
      },
    ),

    listNotificationResources: os.listNotificationResources.handler(
      async ({ input, context }) => {
        const allRows = await database
          .select()
          .from(schema.notificationResources)
          .where(
            eq(schema.notificationResources.targetTypeId, input.targetTypeId),
          );
        // Users / applications only see resources the owning plugin says
        // they can read; services and ungoverned targets are unfiltered.
        const principal = readPrincipalOf(context.user);
        const resolver = getResourceAccessResolver(input.targetTypeId);
        let rows = allRows;
        if (principal !== "service" && resolver) {
          if (!principal) return [];
          const readable = await readableResourceKeysFor({
            principal,
            targetTypeId: input.targetTypeId,
            resolver,
            resourceKeys: allRows.map((r) => r.resourceKey),
          });
          rows = allRows.filter((r) => readable.has(r.resourceKey));
        }
        return rows.map((r) => ({
          resourceKey: r.resourceKey,
          displayLabel: r.displayLabel,
        }));
      },
    ),

    setNotificationResourceParents:
      os.setNotificationResourceParents.handler(
        async ({ input, context }) => {
          const caller = context.user as {
            type: string;
            pluginId?: string;
          };
          if (caller.type !== "service" || !caller.pluginId) {
            throw new ORPCError("FORBIDDEN", {
              message:
                "setNotificationResourceParents is only callable from a service",
            });
          }
          await assertTargetOwnedBy({
            db: database,
            targetTypeId: input.childTargetTypeId,
            callerPluginId: caller.pluginId,
          });

          await database
            .delete(schema.notificationResourceParents)
            .where(
              and(
                eq(
                  schema.notificationResourceParents.childTargetTypeId,
                  input.childTargetTypeId,
                ),
                eq(
                  schema.notificationResourceParents.childResourceKey,
                  input.childResourceKey,
                ),
              ),
            );
          if (input.parents.length > 0) {
            await database
              .insert(schema.notificationResourceParents)
              .values(
                input.parents.map((p) => ({
                  childTargetTypeId: input.childTargetTypeId,
                  childResourceKey: input.childResourceKey,
                  parentTargetTypeId: p.parentTargetTypeId,
                  parentResourceKey: p.parentResourceKey,
                })),
              )
              .onConflictDoNothing();
          }
          return { success: true };
        },
      ),

    registerAlertType: os.registerAlertType.handler(async ({ input, context }) => {
      const caller = context.user as { type: string; pluginId?: string };
      if (caller.type !== "service" || caller.pluginId !== input.ownerPlugin) {
        throw new ORPCError("FORBIDDEN", {
          message: `Plugin ${caller.pluginId ?? "(unknown)"} cannot register alert type ${input.alertTypeId}`,
        });
      }
      try {
        await persistAlertType({ db: database, record: input });
      } catch (error) {
        if (error instanceof AlertTypeTargetNotRegisteredError) {
          throw notFound({
            what: "Notification target",
            message: error.message,
          });
        }
        throw error;
      }
      return { success: true };
    }),

    notifyFollowers: os.notifyFollowers.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };

        const [alertType] = await database
          .select()
          .from(schema.alertTypes)
          .where(eq(schema.alertTypes.alertTypeId, input.alertTypeId))
          .limit(1);
        if (!alertType) {
          throw notFound({
            what: "Alert type",
            message: `Alert type ${input.alertTypeId} is not registered`,
          });
        }
        // SERVICE callers may dispatch only their own plugin's alert types.
        // USER / APPLICATION callers (an automation's service account) are
        // authorized by the `notification.send` rule before this runs.
        if (
          caller.type === "service" &&
          (!caller.pluginId || alertType.ownerPlugin !== caller.pluginId)
        ) {
          throw new ORPCError("FORBIDDEN", {
            message: `Plugin ${caller.pluginId ?? "(unknown)"} cannot dispatch alert type ${input.alertTypeId} (owned by ${alertType.ownerPlugin})`,
          });
        }

        // External audiences (e.g. status-page email subscribers) get every
        // notification, independent of in-app followers. The fan-out runs LAST
        // (from `finishAudienceSinks`, on every path below), AFTER the auth-user
        // deliveries: a sink failure then throws without skipping or duplicating
        // the in-app / external-channel sends. On the outbox/queue retry with
        // the same key the user rows are deduped, the sinks that already
        // succeeded stay claimed, and only the failed sinks are attempted again.
        const finishAudienceSinks = async (
          notifiedCount: number,
        ): Promise<{ notifiedCount: number }> => {
          const failedSinks = await dispatchToAudienceSinks({
            ownerPlugin: alertType.ownerPlugin,
            input,
          });
          // A key-less dispatch cannot be retried safely: without a key there
          // is no claim, so a retry would email the sinks that already
          // succeeded. Only a keyed dispatch throws.
          if (failedSinks.length > 0 && input.idempotencyKey !== undefined) {
            throw new AudienceSinkDeliveryError({
              failedSinkIds: failedSinks,
              idempotencyKey: input.idempotencyKey,
            });
          }
          return { notifiedCount };
        };

        const reached = await resolveFollowRecipients({
          db: database,
          alertTypeId: input.alertTypeId,
          about: input.about,
          importance: input.importance ?? "info",
          environmentId: input.originEnvironmentId ?? null,
          excludeUserIds: input.excludeUserIds,
          defaultUserIds: input.defaultFollowerUserIds,
        });
        // Team channels: only what each TEAM may read (fail closed).
        void dispatchToTeamChannels({ alertType, input });

        // Drop followers who cannot read what the notification is about.
        const graph = await loadFollowGraph({ db: database, subjects: input.about });
        const readers = await filterFollowRecipientsByReadAccess({
          recipients: reached,
          graph,
          resolverFor: (targetTypeId) => getResourceAccessResolver(targetTypeId),
          onError: logAccessResolverError,
        });
        // Rule-gated kinds (anomalies) also need the rule through the roles.
        const authForRules = rpcApi.forPlugin(AuthApi);
        const recipients = await filterByAlertTypeRules({
          ids: readers,
          readRuleIds: alertType.readRuleIds,
          holdersOf: ({ ids, ruleId }) =>
            authForRules.filterUsersByAccessRule({ userIds: ids, accessRule: ruleId }),
          onError: logAccessResolverError,
        });

        if (recipients.length === 0) {
          return finishAudienceSinks(0);
        }

        const {
          title,
          body,
          details,
          importance,
          action,
          collapseKey,
          subjects,
          fields,
          imageUrl,
        } = input;
        const dispatchedAt = new Date();
        const notificationValues = recipients.map((userId) => ({
          userId,
          title,
          body,
          action,
          importance: importance ?? "info",
          collapseKey,
          subjects,
          details,
          idempotencyKey: input.idempotencyKey ?? null,
        }));
        // With an idempotency key, a recipient who already has this
        // notification (a retried send) gets no new row, and only NEWLY
        // inserted rows go on to signals and external channels.
        const inserted = await database
          .insert(schema.notifications)
          .values(notificationValues)
          .onConflictDoNothing()
          .returning({
            id: schema.notifications.id,
            userId: schema.notifications.userId,
          });

        if (inserted.length === 0) {
          return finishAudienceSinks(0);
        }
        const delivered = inserted.map((n) => n.userId);
        await Promise.all(
          delivered.map((userId) => cache.invalidateForUser(userId)),
        );

        for (const notification of inserted) {
          void signalService.sendToUser({
            signal: NOTIFICATION_RECEIVED,
            userId: notification.userId,
            payload: {
              id: notification.id,
              title,
              body,
              importance: importance ?? "info",
            },
          });
        }
        // Map userId -> notificationId so each external-delivery
        // attempt links back to the recipient's own notification row
        // (used by `getDeliveryAttempts` to filter).
        const notificationIdByUser = new Map(
          inserted.map((n) => [n.userId, n.id]),
        );

        // Resolve the RECIPIENT-INDEPENDENT dispatch inputs exactly ONCE for
        // the whole fan-out, then reuse them for every recipient:
        //   1. Per-strategy meta/config/layout (see `preloadStrategyConfigs`).
        //   2. The fully-qualified action + subject deep links.
        // External channels (email, Slack, Teams, ...) render a bare
        // "/catalog/systems/..." path as a broken link, so they need an
        // absolute URL. The in-app read path keeps relative links; only this
        // external-delivery branch qualifies. When BASE_URL is unset we still
        // deliver (links stay relative) rather than dropping the notification.
        const preparedConfigs = await preloadStrategyConfigs(
          strategyRegistry.getStrategies(),
        );
        if (preparedConfigs.size > 0) {
          const baseUrl = process.env.BASE_URL;
          if (!baseUrl) {
            logger.warn(
              "[external-delivery] BASE_URL is not configured; external notification links will be delivered as relative paths and may not resolve in email/chat channels",
            );
          }
          const { action: qualifiedAction, subjects: qualifiedSubjects } =
            qualifyNotificationUrls({ baseUrl, action, subjects });

          const fanOut = await delivery.prepareFanOut({
            recipients: delivered,
            notificationIds: notificationIdByUser,
            preparedConfigs,
            thread:
              input.thread && collapseKey
                ? { key: collapseKey, event: input.thread.event }
                : undefined,
            acknowledge: input.acknowledge,
          });

          for (const userId of delivered) {
            const notificationId = notificationIdByUser.get(userId);
            if (!notificationId) {
              // Insert returned nothing for this user - should not happen
              // (recipients drive the insert), but guard anyway so we
              // never record an attempt with a fabricated id.
              logger.error(
                `[external-delivery] No notification row for user ${userId}, skipping external send`,
              );
              continue;
            }
            void delivery
              .sendToUserChannels({
                userId,
                notificationId,
                notification: {
                  title,
                  body,
                  details,
                  importance: importance ?? "info",
                  alertType: input.alertTypeId,
                },
                preparedConfigs,
                qualifiedAction,
                qualifiedSubjects,
                rich: {
                  source: alertType.displayTitle,
                  fields,
                  imageUrl,
                  timestamp: dispatchedAt.toISOString(),
                },
                fanOut,
              })
              .catch((error) =>
                logger.error(
                  `[external-delivery] Fan-out for user ${userId} failed: ${extractErrorMessage(error)}`,
                ),
              );
          }
        }
        return finishAudienceSinks(delivered.length);
      },
    ),

    notifyUsers: os.notifyUsers.handler(async ({ input }) =>
      notifyUsers({
        ...input,
        acknowledge: input.acknowledge,
      }),
    ),

    // Send transactional notification via ALL enabled strategies
    // No internal notification created - sent directly via external channels
    sendTransactional: os.sendTransactional.handler(async ({ input }) => {
      const { userId, notification } = input;

      // Get all strategies
      const allStrategies = strategyRegistry.getStrategies();

      // Get user info from auth backend
      const authClient = rpcApi.forPlugin(AuthApi);
      const user = await authClient.getUserById({ userId });

      if (!user) {
        return {
          deliveredCount: 0,
          results: [
            {
              strategyId: "none",
              success: false,
              error: "User not found",
            },
          ],
        };
      }

      // Build results for each strategy
      const results: Array<{
        strategyId: string;
        success: boolean;
        error?: string;
      }> = [];

      for (const strategy of allStrategies) {
        // Check if strategy is enabled
        const meta = await strategyService.getStrategyMeta(
          strategy.qualifiedId
        );
        if (!meta.enabled) {
          continue; // Skip disabled strategies
        }

        // Get user preference for contact resolution
        const pref = await strategyService.getUserPreference(
          userId,
          strategy.qualifiedId
        );

        // Resolve contact based on contactResolution type
        const contact = await contactOf({
          userId,
          strategy,
          userEmail: user.email,
          userPreference: pref,
        });

        if (!contact) {
          // Cannot resolve contact for this strategy, skip
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: "Could not resolve user contact for this channel",
          });
          continue;
        }

        // Get strategy config
        const strategyConfig = await strategyService.getStrategyConfig({ strategy });
        if (!strategyConfig) {
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: "Strategy not configured",
          });
          continue;
        }

        // Get layout config if supported
        const layoutConfig = await strategyService.getLayoutConfig({ strategy });

        // Get user config if strategy supports it
        const userPref = await strategyService.getUserPreference(
          userId,
          strategy.qualifiedId
        );

        // Build notification payload
        const payload: NotificationPayload = {
          title: notification.title,
          body: notification.body,
          importance: notification.importance ?? "info",
          action: notification.action,
          timestamp: new Date().toISOString(),
          type: "transactional",
        };

        // Migrate-then-validate the stored per-strategy userConfig against the
        // strategy's own schema before handing it to send().
        const userConfig = await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: userPref?.userConfig,
        });

        // Build send context
        // Erased context: the registered strategy's `send` (built by
        // `defineNotificationStrategy`) parses every config through the
        // strategy's own schema before its typed `send` runs.
        const sendContext: ErasedNotificationSendContext =
          {
            user: {
              userId: user.id,
              email: user.email,
              displayName: user.name ?? undefined,
            },
            contact,
            notification: payload,
            strategyConfig,
            userConfig,
            layoutConfig,
            logger,
          };

        // Send via strategy
        try {
          const result = await strategy.send(sendContext);
          results.push({
            strategyId: strategy.qualifiedId,
            success: result.ok,
            error: result.error,
          });
        } catch (error) {
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: extractErrorMessage(error, "Unknown error"),
          });
        }
      }

      const deliveredCount = results.filter((r) => r.success).length;

      return { deliveredCount, results };
    }),

    // Send an email to a RAW address (no auth account). Delivers via every
    // enabled EMAIL strategy (contactResolution "auth-email", e.g. SMTP),
    // passing `to` directly as the contact and a synthetic (accountless) user.
    // A mandatory unsubscribe link is appended to the markdown body.
    sendRawEmail: os.sendRawEmail.handler(async ({ input }) => {
      const emailStrategies = strategyRegistry
        .getStrategies()
        .filter((s) => s.contactResolution.type === "auth-email");

      const results: Array<{
        strategyId: string;
        success: boolean;
        error?: string;
      }> = [];

      // Markdown body + the mandatory unsubscribe footer (the strategy wraps
      // this in the configured email layout and renders a plain-text fallback).
      const body =
        `${input.body}\n\n---\n\n` +
        `You are receiving this because you subscribed to status updates. ` +
        `[Unsubscribe](${input.unsubscribeUrl}).`;

      for (const strategy of emailStrategies) {
        const meta = await strategyService.getStrategyMeta(strategy.qualifiedId);
        if (!meta.enabled) continue;

        const strategyConfig = await strategyService.getStrategyConfig({ strategy });
        if (!strategyConfig) {
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: "Strategy not configured",
          });
          continue;
        }

        const layoutConfig = await strategyService.getLayoutConfig({ strategy });
        // No auth account -> no stored per-user config; validate an empty one
        // against the strategy's schema so defaults are applied.
        const userConfig = await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: undefined,
        });

        const payload: NotificationPayload = {
          title: input.subject,
          body,
          importance: input.importance ?? "info",
          action: { label: "Unsubscribe", url: input.unsubscribeUrl },
          type: "transactional",
        };

        // Erased context, parsed by the registered strategy's `send`.
        const sendContext: ErasedNotificationSendContext = {
          // Synthetic, accountless recipient identity.
          user: { userId: "", email: input.to },
          contact: input.to,
          notification: payload,
          strategyConfig,
          userConfig,
          layoutConfig,
          logger,
        };

        try {
          const result = await strategy.send(sendContext);
          results.push({
            strategyId: strategy.qualifiedId,
            success: result.ok,
            error: result.error,
          });
        } catch (error) {
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: extractErrorMessage(error, "Unknown error"),
          });
        }
      }

      const deliveredCount = results.filter((r) => r.success).length;
      return { deliveredCount, results };
    }),

    // ==========================================================================
    // DELIVERY STRATEGY ADMIN ENDPOINTS
    // ==========================================================================

    getDeliveryStrategies: os.getDeliveryStrategies.handler(async () => {
      const strategies = strategyRegistry.getStrategies();

      // One read for the enabled flag, settings and layout of every channel.
      const settings = await strategyService.getStrategySettings({ strategies });
      const deliveries = await loadDeliveryStates({
        database,
        logger,
        strategyIds: strategies.map((strategy) => strategy.qualifiedId),
        now: new Date(),
      });

      const result = await Promise.all(
        strategies.map(async (strategy) => {
          const stored = settings.get(strategy.qualifiedId);
          const meta = stored?.meta ?? { enabled: false };
          const config = redactedSettings({
            schema: strategy.config,
            stored: stored?.config,
          });
          const storedSecretFields = storedSecretFieldsOf({
            schema: strategy.config.schema,
            data: toConfigRecord(stored?.config),
          });
          const layoutConfig = strategy.layoutConfig
            ? redactedSettings({
                schema: strategy.layoutConfig,
                stored: stored?.layoutConfig,
              })
            : undefined;

          // Determine if strategy requires user config or OAuth
          const requiresUserConfig = !!strategy.userConfig;
          const requiresOAuthLink =
            strategy.contactResolution.type === "oauth-link";

          // Build JSON schema for DynamicForm
          const configSchema = toJsonSchema(strategy.config.schema);
          const userConfigSchema = strategy.userConfig
            ? toJsonSchema(strategy.userConfig.schema)
            : undefined;
          const layoutConfigSchema = strategy.layoutConfig
            ? toJsonSchema(strategy.layoutConfig.schema)
            : undefined;

          return {
            qualifiedId: strategy.qualifiedId,
            displayName: resolveText(strategy.label),
            description: resolveOptionalText(strategy.description),
            icon: strategy.icon,
            ownerPluginId: strategy.ownerPluginId,
            contactResolution: {
              type: strategy.contactResolution.type,
              ...(strategy.contactResolution.type === "user-config"
                ? { field: strategy.contactResolution.field }
                : {}),
            },
            requiresUserConfig,
            requiresOAuthLink,
            configSchema,
            userConfigSchema,
            layoutConfigSchema,
            enabled: meta.enabled,
            configured: isChannelConfigured({ strategy, stored: stored?.config }),
            delivery: deliveries.get(strategy.qualifiedId) ?? { state: "unknown" as const },
            config: toConfigRecord(config),
            storedSecretFields,
            layoutConfig: toConfigRecord(layoutConfig),
            adminInstructions: resolveNotificationInstructions({
              instructions: strategy.adminInstructions,
              publicBaseUrl: publicBaseUrl({ env: process.env }),
            }),
            ...(strategy.capabilities.interactions
              ? {
                  interactionsUrl: `${publicBaseUrl({ env: process.env })}/api/notification/interactions/${strategy.qualifiedId}`,
                }
              : {}),
          };
        })
      );

      return result;
    }),

    updateDeliveryStrategy: os.updateDeliveryStrategy.handler(
      async ({ input }) => {
        const { strategyId, enabled, config, layoutConfig } = input;

        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
        if (!strategy) {
          throw notFound({ what: "Strategy", id: strategyId });
        }

        // Update meta-config (enabled state)
        await strategyService.setStrategyMeta(strategyId, { enabled });

        // Update config if provided
        if (config !== undefined) {
          await strategyService.setStrategyConfig({ strategy, config });
          await getConfigChangedSink()?.({ strategyQualifiedId: strategyId });
          // Probe the sign-in server of a personal channel on save (never on
          // a timer): the admin card shows whether its OAuth server is on.
          await identity
            ?.probeAfterSave({ strategyId })
            .catch((error: unknown) =>
              logger.warn(
                `[identity] Sign-in probe for ${strategyId} failed: ${extractErrorMessage(error)}`,
              ),
            );
        }

        // Update layout config if provided
        if (layoutConfig !== undefined && strategy.layoutConfig) {
          await strategyService.setLayoutConfig({ strategy, config: layoutConfig });
        }
      }
    ),

    // ==========================================================================
    // USER DELIVERY PREFERENCE ENDPOINTS
    // ==========================================================================

    getUserDeliveryChannels: os.getUserDeliveryChannels.handler(
      async ({ context }) => {
        const userId = (context.user as RealUser).id;
        const strategies = strategyRegistry.getStrategies();

        // Decrypted: a channel may need a secret to know its address. Only the
        // redacted view of the settings is returned below.
        const strategyIds = strategies.map((strategy) => strategy.qualifiedId);
        const [prefsMap, metas] = await Promise.all([
          strategyService.getUserPreferences({ userId, strategyIds }),
          strategyService.getStrategyMetas({ strategyIds }),
        ]);

        // Get enabled strategies only
        const enabledStrategies = strategies.map((strategy) => ({
          strategy,
          enabled: metas.get(strategy.qualifiedId)?.enabled ?? false,
        }));

        // Personal channels are ready when the user has an ACTIVE identity.
        const identityReady = new Set<string>();
        for (const { strategy, enabled } of enabledStrategies) {
          if (!enabled || strategy.contactResolution.type !== "identity") continue;
          const contacts = await identity?.contactsFor({ strategy, userIds: [userId] });
          if (contacts?.has(userId)) identityReady.add(strategy.qualifiedId);
        }

        const result = await Promise.all(
          enabledStrategies
          .filter((s) => s.enabled)
          .map(async ({ strategy }) => {
            const pref = prefsMap.get(strategy.qualifiedId);

            // Determine if channel is configured (ready to send)
            let isConfigured = false;
            const resType = strategy.contactResolution.type;

            switch (resType) {
              case "auth-email": {
                // Just needs the user's email - always configured
                isConfigured = true;
                break;
              }
              case "custom": {
                // The channel decides: configured when it can reach this person.
                isConfigured =
                  (await contactOf({
                    userId,
                    strategy,
                    userEmail: (context.user as RealUser).email,
                    userPreference: pref
                      ? { externalId: pref.externalId, userConfig: pref.userConfig }
                      : undefined,
                  })) !== undefined;
                break;
              }
              case "oauth-link": {
                // Need to be linked
                isConfigured = !!pref?.linkedAt;
                break;
              }
              case "user-config": {
                // Need user to provide config, unless the strategy reaches
                // them through their account email without it.
                const resolution = strategy.contactResolution;
                isConfigured =
                  !!pref?.userConfig ||
                  (resolution.type === "user-config" &&
                    resolution.fallbackToEmail === true &&
                    !!(context.user as RealUser).email);
                break;
              }
              case "identity": {
                isConfigured = identityReady.has(strategy.qualifiedId);
                break;
              }
              default: {
                throw new Error(`Unknown contact resolution type: ${resType}`);
              }
            }

            // Build JSON schema for user config (if applicable)
            const userConfigSchema = strategy.userConfig
              ? toJsonSchema(strategy.userConfig.schema)
              : undefined;
            const userConfigView = strategyService.viewUserConfig({
              strategyId: strategy.qualifiedId,
              userConfig: pref?.userConfig,
            });

            return {
              strategyId: strategy.qualifiedId,
              displayName: resolveText(strategy.label),
              description: resolveOptionalText(strategy.description),
              icon: strategy.icon,
              contactResolution: {
                type: resType,
              },
              enabled: pref?.enabled ?? true,
              isConfigured,
              linkedAt: pref?.linkedAt ? new Date(pref.linkedAt) : undefined,
              userConfigSchema,
              userConfig: userConfigView?.config,
              storedUserSecretFields: userConfigView?.storedSecretFields ?? [],
              userInstructions: resolveNotificationInstructions({
                instructions: strategy.userInstructions,
                publicBaseUrl: publicBaseUrl({ env: process.env }),
              }),
            };
          }),
        );

        return result;
      }
    ),

    setUserDeliveryPreference: os.setUserDeliveryPreference.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId, enabled, userConfig } = input;

        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
        if (!strategy) {
          throw notFound({ what: "Strategy", id: strategyId });
        }

        await strategyService.setUserPreference(userId, strategyId, {
          enabled,
          // Switching a channel on or off sends no settings: keep them.
          ...(userConfig === undefined ? {} : { userConfig }),
        });
      }
    ),

    getDeliveryOAuthUrl: os.getDeliveryOAuthUrl.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId, returnUrl } = input;

        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
        if (!strategy) {
          throw notFound({ what: "Strategy", id: strategyId });
        }

        if (!strategy.oauth) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Strategy ${strategyId} does not support OAuth`,
          });
        }

        // Get strategy config to pass to OAuth functions
        const strategyConfig = await strategyService.getStrategyConfig({ strategy });
        if (!strategyConfig) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Strategy ${strategyId} is not configured. Please configure it in admin settings first.`,
          });
        }

        // Build the OAuth authorization URL
        const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
        const callbackUrl = `${baseUrl}/api/notification/oauth/${strategyId}/callback`;
        const defaultReturnUrl = resolveRoute(notificationRoutes.routes.settings);

        // Signed, expiring state bound to this user + strategy (CSRF and
        // account-linking protection). The callback verifies the signature,
        // so a hand-crafted state can never attach tokens to another user.
        const state = signOAuthState({
          userId,
          returnUrl,
          purpose: notificationOAuthStatePurpose(strategyId),
          defaultReturnUrl,
        });

        // Ask the channel for its credentials and endpoints (may be async).
        const { clientId } = await strategy.oauth.client({ config: strategyConfig });
        const { authorizationUrl } = await strategy.oauth.endpoints({
          config: strategyConfig,
        });

        // Build authorization URL
        const url = new URL(authorizationUrl);
        url.searchParams.set("client_id", clientId);
        url.searchParams.set("redirect_uri", callbackUrl);
        url.searchParams.set("scope", strategy.oauth.scopes.join(" "));
        url.searchParams.set("state", state);
        url.searchParams.set("response_type", "code");

        return { authUrl: url.toString() };
      }
    ),

    unlinkDeliveryChannel: os.unlinkDeliveryChannel.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId } = input;

        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
        if (!strategy) {
          throw notFound({ what: "Strategy", id: strategyId });
        }

        // Clear OAuth tokens
        await strategyService.clearOAuthTokens(userId, strategyId);
      }
    ),

    // Send a test notification to the current user via a specific strategy
    // ==========================================================================
    // DELIVERY SCHEDULE: QUIET HOURS AND DIGESTS
    // ==========================================================================

    getMyDeliverySchedule: os.getMyDeliverySchedule.handler(
      async ({ context }) => {
        const userId = (context.user as RealUser).id;
        return loadMySchedule({ userId });
      },
    ),

    setMyDeliverySchedule: os.setMyDeliverySchedule.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { quietHours, channels } = input;

        if (quietHours?.enabled && quietHours.start === quietHours.end) {
          throw new ORPCError("BAD_REQUEST", {
            message:
              "Quiet hours need different start and end times (use 22:00 to 07:00, not 22:00 to 22:00).",
          });
        }
        for (const channel of channels ?? []) {
          if (!strategyRegistry.getStrategy({ qualifiedId: channel.strategyId })) {
            throw new ORPCError("BAD_REQUEST", {
              message: `Unknown delivery channel ${channel.strategyId}. Find ids with notification.getUserDeliveryChannels.`,
            });
          }
        }

        if (quietHours) {
          await scheduleStore.setQuietHours({
            userId,
            quiet: {
              timeZone: quietHours.timeZone,
              quietHoursEnabled: quietHours.enabled,
              quietStart: quietHours.start,
              quietEnd: quietHours.end,
              criticalBypass: quietHours.criticalBypass,
            },
          });
        }
        for (const channel of channels ?? []) {
          await scheduleStore.setChannel({
            userId,
            strategyQualifiedId: channel.strategyId,
            prefs: {
              mode: channel.mode,
              dailyAt: channel.dailyAt,
              respectQuietHours: channel.respectQuietHours,
            },
          });
        }
        // A changed schedule must not leave notifications waiting on the old
        // one: release what is held (the flush job delivers it within a
        // minute, under the NEW settings for anything still to come).
        await digestStore.releaseNow({ userId, now: new Date() });

        return loadMySchedule({ userId });
      },
    ),

    // ==========================================================================
    // LINKED CHAT ACCOUNTS (identity behind interactive buttons)
    // ==========================================================================

    listMyChatAccounts: os.listMyChatAccounts.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;
      const identities = await interactionStore.listIdentities({ userId });
      return identities.map((identity) => ({
        strategyId: identity.strategyQualifiedId,
        channelName: resolveOptionalText(
          strategyRegistry.getStrategy({ qualifiedId: identity.strategyQualifiedId })?.label,
          ) ?? identity.strategyQualifiedId,
        externalUserId: identity.externalUserId,
        displayName: identity.displayName,
        linkedAt: identity.linkedAt,
      }));
    }),

    unlinkMyChatAccount: os.unlinkMyChatAccount.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        await interactionStore.unlinkIdentity({
          userId,
          strategyQualifiedId: input.strategyId,
          externalUserId: input.externalUserId,
        });
      },
    ),

    getChatLinkRequest: os.getChatLinkRequest.handler(
      async ({ input, context }): Promise<ChatLinkRequest> => {
        // A team channel link is bound to the clicking chat account, not to
        // the signed-in person (see `startClickerChatLink`).
        const challenge = await verification.inspect({
          userId: input.clicker
            ? clickerPrincipalFromParam(input.clicker)
            : (context.user as RealUser).id,
          purpose: CHAT_LINK_PURPOSE,
          challengeId: input.id,
        });
        if (!challenge) return { status: "expired" };
        if (challenge.status === "not-yours") return { status: "other-user" };
        const link = parseChatLinkContext(challenge.context);
        if (!link) return { status: "expired" };
        if (
          input.clicker &&
          input.clicker !== `${link.strategyId}:${link.externalUserId}`
        ) {
          return { status: "expired" };
        }
        return {
          status: "pending",
          id: input.id,
          strategyId: link.strategyId,
          channelName:
            resolveOptionalText(
              strategyRegistry.getStrategy({ qualifiedId: link.strategyId })?.label,
            ) ?? link.strategyId,
          externalUserId: link.externalUserId,
          displayName: link.displayName ?? null,
          expiresAt: challenge.expiresAt,
          attemptsLeft: challenge.attemptsLeft,
        };
      },
    ),

    claimChatLink: os.claimChatLink.handler(
      async ({ input, context }): Promise<ClaimChatLinkResult> => {
        const userId = (context.user as RealUser).id;
        // The link names a challenge bound to the clicking chat account; it
        // must still be live and name the same account as the URL.
        const challenge = await verification.inspect({
          userId: clickerPrincipalFromParam(input.clicker),
          purpose: CHAT_LINK_PURPOSE,
          challengeId: input.id,
        });
        if (!challenge || challenge.status === "not-yours") {
          return { status: "expired" };
        }
        const link = parseChatLinkContext(challenge.context);
        if (
          !link ||
          input.clicker !== `${link.strategyId}:${link.externalUserId}`
        ) {
          return { status: "expired" };
        }
        await interactionStore.claimChatLink({
          strategyQualifiedId: link.strategyId,
          externalUserId: link.externalUserId,
          userId,
          expiresAt: new Date(Date.now() + CHAT_LINK_TTL_MS),
        });
        return {
          status: "claimed",
          channelName:
            resolveOptionalText(
              strategyRegistry.getStrategy({ qualifiedId: link.strategyId })?.label,
            ) ?? link.strategyId,
        };
      },
    ),

    confirmChatLink: os.confirmChatLink.handler(
      async ({ input, context }): Promise<ConfirmChatLinkResult> => {
        const userId = (context.user as RealUser).id;
        // A team channel link carries no code: its chat account is claimed
        // first and then gets a code bound to the CLAIMING user (redeemed
        // below without `clicker`). Never let a clicker-bound challenge link
        // whoever happens to be signed in.
        if (input.clicker) return { status: "expired" };
        const confirmed = await verification.confirm({
          userId,
          purpose: CHAT_LINK_PURPOSE,
          challengeId: input.id,
          code: input.code,
        });
        if (!confirmed.ok) {
          switch (confirmed.reason) {
            case "wrong": {
              return {
                status: "wrong-code",
                attemptsLeft: confirmed.attemptsLeft,
              };
            }
            case "locked": {
              return { status: "locked" };
            }
            case "not-yours": {
              return { status: "other-user" };
            }
            default: {
              return { status: "expired" };
            }
          }
        }
        const link = parseChatLinkContext(confirmed.context);
        if (!link) return { status: "expired" };
        const linked = await interactionStore.linkIdentity({
          strategyQualifiedId: link.strategyId,
          externalUserId: link.externalUserId,
          userId,
          displayName: link.displayName ?? null,
        });
        return linked.ok
          ? { status: "linked" }
          : { status: "linked-to-other-user" };
      },
    ),

    // Personal channel identities (separate module, same contract).
    ...createIdentityHandlers({
      identity,
      rpcApi,
      enqueueSync: enqueueIdentitySync,
    }),

    testDeliveryStrategy: os.testDeliveryStrategy.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId, config } = input;
        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
        if (!strategy) throw notFound({ what: "Strategy", id: strategyId });

        const authClient = rpcApi.forPlugin(AuthApi);
        const user = await authClient.getUserById({ userId });
        if (!user) {
          return { ok: false, message: "Your user could not be found." };
        }
        const pref = await strategyService.getUserPreference(userId, strategyId);
        const contact = await contactOf({
          userId,
          strategy,
          userEmail: user.email,
          userPreference: pref,
        });
        const stored = await strategyService.getStrategyConfig({ strategy });
        return testStrategyDraft({
          strategy,
          channelLabel: resolveText(strategy.label),
          draftConfig: config,
          storedConfig: toConfigRecord(stored),
          layoutConfig: await strategyService.getLayoutConfig({ strategy }),
          user: {
            userId: user.id,
            email: user.email,
            displayName: user.name ?? undefined,
          },
          contact,
          userConfig: await resolveStrategyUserConfig({
            userConfigSchema: strategy.userConfig,
            storedUserConfig: pref?.userConfig,
          }),
          settingsUrl: settingsUrlOf(),
          logger,
        });
      },
    ),

    sendTestNotification: os.sendTestNotification.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId } = input;

        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
        if (!strategy) {
          return { success: false, error: `Strategy not found: ${strategyId}` };
        }

        // Check strategy is enabled
        const meta = await strategyService.getStrategyMeta(strategyId);
        if (!meta.enabled) {
          return {
            success: false,
            error: "This channel is not enabled by your administrator",
          };
        }

        // Get user info
        const authClient = rpcApi.forPlugin(AuthApi);
        const user = await authClient.getUserById({ userId });
        if (!user) {
          return { success: false, error: "User not found" };
        }

        // Get user preference to resolve contact
        const pref = await strategyService.getUserPreference(
          userId,
          strategyId
        );
        const contact = await contactOf({
          userId,
          strategy,
          userEmail: user.email,
          userPreference: pref,
        });

        if (!contact) {
          return {
            success: false,
            error:
              "Channel not configured - please set up your contact information first",
          };
        }

        // Get strategy config
        const strategyConfig = await strategyService.getStrategyConfig({ strategy });
        if (!strategyConfig) {
          return {
            success: false,
            error: "Channel not configured by administrator",
          };
        }

        const layoutConfig = await strategyService.getLayoutConfig({ strategy });

        // Build test notification that exercises the rich surface of the
        // channel (title, markdown, fields, source, link button, timestamp).
        const testNotification: NotificationPayload = buildTestNotification({
          channelLabel: resolveText(strategy.label),
          settingsUrl: settingsUrlOf(),
        });

        // Migrate-then-validate the stored per-strategy userConfig against the
        // strategy's own schema before handing it to send().
        const userConfig = await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: pref?.userConfig,
        });

        // Build send context
        // Erased context: the registered strategy's `send` (built by
        // `defineNotificationStrategy`) parses every config through the
        // strategy's own schema before its typed `send` runs.
        const sendContext: ErasedNotificationSendContext =
          {
            user: {
              userId: user.id,
              email: user.email,
              displayName: user.name ?? undefined,
            },
            contact,
            notification: testNotification,
            strategyConfig,
            userConfig,
            layoutConfig,
            logger,
          };

        // Send via strategy
        try {
          const result = await strategy.send(sendContext);
          return { success: result.ok, error: result.error };
        } catch (error) {
          return {
            success: false,
            error:
              extractErrorMessage(error, "Failed to send test notification"),
          };
        }
      }
    ),
  });
};

/** Absolute (when BASE_URL is set) link to the personal notification settings. */
function settingsUrlOf(): string {
  const baseUrl = process.env.BASE_URL;
  const settingsPath = resolveRoute(notificationRoutes.routes.settings);
  return baseUrl ? `${baseUrl.replace(/\/$/, "")}${settingsPath}` : settingsPath;
}

function followHref({
  template,
  resourceKey,
}: {
  template: string | null | undefined;
  resourceKey: string;
}): { href?: string } {
  return template ? { href: fillLinkTemplate({ template, resourceKey }) } : {};
}
