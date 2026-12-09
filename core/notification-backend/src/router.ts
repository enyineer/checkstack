import { summarizeAttemptCounts } from "./delivery-attempts";
import { implement, ORPCError } from "@orpc/server";
import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
  type RealUser,
  type ConfigService,
  toJsonSchema,
  type NotificationStrategyRegistry,
  type RpcClient,
  type NotificationPayload,
  type NotificationSendContext,
  Logger,
  signOAuthState,
} from "@checkstack/backend-api";
import { notificationOAuthStatePurpose } from "./oauth-callback-handler";
import {
  notificationContract,
  type DeliverySchedule,
  NOTIFICATION_RECEIVED,
  NOTIFICATION_READ,
  notificationRoutes,
  qualifyNotificationUrls,
} from "@checkstack/notification-common";
import { resolveRoute } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import type { SignalService } from "@checkstack/signal-common";
import type { NotificationCache } from "./cache";
import { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import {
  getUserNotifications,
  getUserNotificationThreads,
  deleteNotificationThread,
  getUnreadCount,
  markAsRead,
  deleteNotification,
  getAllGroups,
  getEnrichedUserSubscriptions,
  subscribeToGroup,
  unsubscribeFromGroup,
} from "./service";
import {
  deriveGroupId,
  provisionGroupsForResource,
  provisionGroupsForSpec,
  resolveInheritedGroupIds,
  resolveInheritedGroups,
  teardownGroupsForResource,
} from "./subscription-engine";
import {
  retentionConfigV1,
  RETENTION_CONFIG_VERSION,
  RETENTION_CONFIG_ID,
} from "./retention-config";
import {
  createStrategyService,
  type StrategyService,
} from "./strategy-service";
import {
  filterRecipientsByReadAccess,
  filterVisibleGroupIds,
  readPrincipalOf,
  type GroupResourceIndex,
  type NotificationReadPrincipal,
  type NotificationResourceAccessResolver,
} from "./resource-access";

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
    const result = await resolver.filterReadable({
      targetTypeId,
      principals: [principal],
      resourceKeys,
    });
    return result.get(principal.userId) ?? new Set();
  } catch {
    // Fail closed, like every other access check.
    return new Set();
  }
}
import { resolveStrategyUserConfig } from "./resolve-user-config";
import { resolveContact } from "./resolve-contact";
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
import { extractErrorMessage } from "@checkstack/common";

/**
 * Substitute `{resourceKey}` in a stored legacy template to get the
 * actual legacy groupId to seed from.
 */
function makeLegacyResolver(template: string): (resourceKey: string) => string {
  return (resourceKey: string) =>
    template.replaceAll('{resourceKey}', resourceKey);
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
    throw new ORPCError("NOT_FOUND", {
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
   * External-audience sinks (e.g. status-page email subscribers). Read lazily so
   * a plugin can contribute a sink after this router is built. Invoked ONCE per
   * `notifyForSubscription`, fire-and-forget, alongside the auth-user fan-out.
   */
  getAudienceSinks?: () => import("./audience").NotificationAudienceSink[];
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
  /** Prebuilt delivery orchestration (index.ts shares it with the flush job). */
  externalDelivery?: ExternalDelivery;
}

function toThreadNotification(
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
  getAudienceSinks = () => [],
  getResourceAccessResolver = () => {
    return;
  },
  scheduleStore = createScheduleStore({ db: database }),
  digestStore = createDigestStore({ db: database }),
  threadStore = createThreadStore({ db: database }),
  interactionStore = createInteractionStore({ db: database }),
  acknowledgeActions = createAcknowledgeActionRegistry(),
  externalDelivery,
}: NotificationRouterDeps) => {
  /** Load the spec/target facts that map a group id to its owning resource. */
  const loadGroupResourceIndex = async (): Promise<GroupResourceIndex> => {
    const [specs, targets] = await Promise.all([
      database
        .select({
          ownerPlugin: schema.subscriptionSpecs.ownerPlugin,
          localId: schema.subscriptionSpecs.localId,
          targetTypeId: schema.subscriptionSpecs.targetTypeId,
        })
        .from(schema.subscriptionSpecs),
      database
        .select({
          targetTypeId: schema.notificationTargets.targetTypeId,
          legacyGroupIdTemplate:
            schema.notificationTargets.legacyGroupIdTemplate,
        })
        .from(schema.notificationTargets),
    ]);
    return { specs, targets };
  };

  const logAccessResolverError = (error: unknown) => {
    logger.error(
      `[notification] resource access resolver failed (failing closed): ${extractErrorMessage(error)}`,
    );
  };

  /**
   * The subset of `groupIds` a request caller may see / subscribe to. Trusted
   * services see everything; users and applications are filtered by the
   * owning plugin's read-access resolver.
   */
  const visibleGroupIdsFor = async ({
    user,
    groupIds,
  }: {
    user: RpcContext["user"];
    groupIds: string[];
  }): Promise<Set<string>> => {
    const principal = readPrincipalOf(user);
    if (principal === "service") return new Set(groupIds);
    if (!principal) return new Set();
    return filterVisibleGroupIds({
      principal,
      groupIds,
      index: await loadGroupResourceIndex(),
      getResolver: getResourceAccessResolver,
      onError: logAccessResolverError,
    });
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
    for (const strategy of strategies) {
      const meta = await strategyService.getStrategyMeta(strategy.qualifiedId);
      if (!meta.enabled) {
        logger.debug(
          `[external-delivery] Strategy ${strategy.qualifiedId} is disabled, skipping`,
        );
        continue;
      }

      const strategyConfig = await strategyService.getStrategyConfig(
        strategy.qualifiedId,
      );
      if (!strategyConfig) {
        logger.debug(
          `[external-delivery] No strategyConfig for ${strategy.qualifiedId}, skipping`,
        );
        continue;
      }

      const layoutConfig = await strategyService.getLayoutConfig(
        strategy.qualifiedId,
      );
      byStrategyId.set(strategy.qualifiedId, { strategyConfig, layoutConfig });
    }
    return byStrategyId;
  };

  /**
   * Fan a `notifyForSubscription` out to the registered EXTERNAL-audience sinks
   * (e.g. status-page email subscribers) exactly once. Fire-and-forget per sink
   * with contained errors so a sink failure never affects the auth-user path.
   *
   * The event carries only the CONCRETE affected systems; a group-scoped sink
   * expands catalog groups against its own live source at send time. The
   * platform never expands groups here (that would be a second, drift-prone copy
   * of catalog membership alongside the widget's live `getGroups`).
   */
  const dispatchToAudienceSinks = async ({
    spec,
    input,
  }: {
    spec: typeof schema.subscriptionSpecs.$inferSelect;
    input: {
      title: string;
      body: string;
      importance?: "info" | "warning" | "critical";
      resourceKeys: string[];
      subjects?: NotificationPayload["subjects"];
      action?: { label: string; url: string };
      originEnvironmentId?: string;
    };
  }): Promise<void> => {
    const sinks = getAudienceSinks();
    if (sinks.length === 0) return;
    // Affected concrete systems: prefer `catalog.system` subjects, else the
    // spec's resourceKeys (incident/maintenance pass the systemIds as keys).
    const subjectSystemIds = (input.subjects ?? [])
      .filter((s) => s.kind === "catalog.system")
      .map((s) => s.id);
    const systemIds =
      subjectSystemIds.length > 0 ? subjectSystemIds : input.resourceKeys;
    const event = {
      title: input.title,
      body: input.body,
      importance: input.importance ?? ("info" as const),
      systemIds,
      sourcePluginId: spec.ownerPlugin,
      ...(input.originEnvironmentId
        ? { originEnvironmentId: input.originEnvironmentId }
        : {}),
      ...(input.action?.url ? { link: input.action.url } : {}),
    };
    await Promise.all(
      sinks.map(async (sink) => {
        try {
          await sink.deliver(event);
        } catch (error) {
          logger.error("[audience] sink delivery failed:", error);
        }
      }),
    );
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
    const [schedules, pending, strategies] = await Promise.all([
      scheduleStore.loadForUsers({ userIds: [userId] }),
      digestStore.countPending({ userId }),
      Promise.all(
        strategyRegistry.getStrategies().map(async (strategy) => ({
          strategy,
          meta: await strategyService.getStrategyMeta(strategy.qualifiedId),
        })),
      ),
    ]);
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
            displayName: strategy.displayName,
            mode: prefs.mode,
            dailyAt: prefs.dailyAt,
            respectQuietHours: prefs.respectQuietHours,
            pendingCount: pendingBy.get(strategy.qualifiedId) ?? 0,
          };
        }),
    };
  };

  // Create contract implementer with context type AND auto auth middleware
  const os = implement(notificationContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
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
            items: result.notifications.map((n) => ({
              id: n.id,
              userId: n.userId,
              title: n.title,
              body: n.body,
              action: n.action ?? undefined,
              importance: n.importance as "info" | "warning" | "critical",
              isRead: n.isRead,
              collapseKey: n.collapseKey ?? undefined,
              subjects: n.subjects ?? undefined,
              createdAt: n.createdAt,
            })),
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
                const notifications = t.members.map((m) => toThreadNotification(m));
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
      void signalService.sendToUser(NOTIFICATION_READ, userId, {
        notificationId: input.id,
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
        void signalService.sendToUser(NOTIFICATION_READ, userId, {});
      },
    ),

    // ==========================================================================
    // GROUP & SUBSCRIPTION ENDPOINTS
    // ==========================================================================

    getGroups: os.getGroups.handler(async ({ context }) => {
      // userType: "authenticated" - services see every group; users and
      // applications only groups whose owning resource they can read.
      const allGroups = await getAllGroups(database);
      const visible = await visibleGroupIdsFor({
        user: context.user,
        groupIds: allGroups.map((g) => g.id),
      });
      const groups = allGroups.filter((g) => visible.has(g.id));
      return groups.map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        ownerPlugin: g.ownerPlugin,
        createdAt: g.createdAt,
      }));
    }),

    getSubscriptions: os.getSubscriptions.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;
      return cache.wrapSubscriptions(userId, () =>
        getEnrichedUserSubscriptions(database, userId),
      );
    }),

    subscribe: os.subscribe.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      // A group tied to a resource the caller cannot read is answered exactly
      // like a missing group, so subscribing cannot probe for private ones.
      const visible = await visibleGroupIdsFor({
        user: context.user,
        groupIds: [input.groupId],
      });
      if (!visible.has(input.groupId)) {
        throw new ORPCError("NOT_FOUND", {
          message: `Notification group '${input.groupId}' does not exist. It may not have been created yet.`,
        });
      }
      try {
        await subscribeToGroup(database, userId, input.groupId);
      } catch (error) {
        // Convert group-not-found errors to proper ORPC errors
        const message = extractErrorMessage(error);
        if (message.includes("does not exist")) {
          throw new ORPCError("NOT_FOUND", {
            message: `Notification group '${input.groupId}' does not exist. It may not have been created yet.`,
          });
        }
        throw error;
      }
      await cache.invalidateSubscriptions(userId);
    }),

    unsubscribe: os.unsubscribe.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      await unsubscribeFromGroup(database, userId, input.groupId);
      await cache.invalidateSubscriptions(userId);
    }),

    getMySubscriptionStatus: os.getMySubscriptionStatus.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        if (input.groupIds.length === 0) return {};

        const { eq, and, inArray } = await import("drizzle-orm");
        const rows = await database
          .select({ groupId: schema.notificationSubscriptions.groupId })
          .from(schema.notificationSubscriptions)
          .where(
            and(
              eq(schema.notificationSubscriptions.userId, userId),
              inArray(
                schema.notificationSubscriptions.groupId,
                input.groupIds,
              ),
            ),
          );

        const subscribed = new Set(rows.map((r) => r.groupId));
        return Object.fromEntries(
          input.groupIds.map((id) => [id, subscribed.has(id)]),
        );
      },
    ),

    // ==========================================================================
    // ADMIN SETTINGS ENDPOINTS
    // Contract meta: userType: "user", accessRules: [notificationAdmin]
    // ==========================================================================

    getRetentionSchema: os.getRetentionSchema.handler(() => {
      return toJsonSchema(retentionConfigV1);
    }),

    getRetentionSettings: os.getRetentionSettings.handler(async () => {
      const config = await configService.get(
        RETENTION_CONFIG_ID,
        retentionConfigV1,
        RETENTION_CONFIG_VERSION
      );
      return config ?? { enabled: false, retentionDays: 30 };
    }),

    setRetentionSettings: os.setRetentionSettings.handler(async ({ input }) => {
      await configService.set(
        RETENTION_CONFIG_ID,
        retentionConfigV1,
        RETENTION_CONFIG_VERSION,
        input
      );
    }),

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

      return {
        items: rows.map((row) => ({
          id: row.id,
          notificationId: row.notificationId,
          strategyQualifiedId: row.strategyQualifiedId,
          attemptedAt: row.attemptedAt,
          status: row.status,
          errorMessage: row.errorMessage,
          durationMs: row.durationMs,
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
            legacyGroupIdTemplate: input.legacyGroupIdTemplate,
          })
          .onConflictDoUpdate({
            target: [schema.notificationTargets.targetTypeId],
            set: {
              ownerPlugin: input.ownerPlugin,
              resourceKind: input.resourceKind,
              parentTargetTypeId: input.parentTargetTypeId,
              legacyGroupIdTemplate: input.legacyGroupIdTemplate,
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
        legacyGroupIdTemplate: row.legacyGroupIdTemplate ?? undefined,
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
        const target = await assertTargetOwnedBy({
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

        const [refreshed] = await database
          .select()
          .from(schema.notificationResources)
          .where(
            and(
              eq(schema.notificationResources.targetTypeId, input.targetTypeId),
              eq(
                schema.notificationResources.resourceKey,
                input.resource.resourceKey,
              ),
            ),
          )
          .limit(1);
        if (refreshed) {
          await provisionGroupsForResource({
            db: database,
            targetTypeId: input.targetTypeId,
            resource: refreshed,
          });
          // Run legacy migration seed for any spec freshly bound to this
          // resource (idempotent — subscription_migrations gates it).
          if (target.legacyGroupIdTemplate) {
            const specs = await database
              .select()
              .from(schema.subscriptionSpecs)
              .where(
                eq(schema.subscriptionSpecs.targetTypeId, input.targetTypeId),
              );
            for (const spec of specs) {
              await provisionGroupsForSpec({
                db: database,
                spec,
                legacyGroupIdFor: makeLegacyResolver(
                  target.legacyGroupIdTemplate,
                ),
              });
            }
          }
        }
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
        const target = await assertTargetOwnedBy({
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

        // Provision groups for every spec already registered against this
        // target. This is the path catalog hits on platform startup —
        // each plugin then registers its spec and the spec-side
        // provisioning loop seeds it from the legacy groups.
        const specs = await database
          .select()
          .from(schema.subscriptionSpecs)
          .where(eq(schema.subscriptionSpecs.targetTypeId, input.targetTypeId));
        const refreshed = await database
          .select()
          .from(schema.notificationResources)
          .where(
            eq(schema.notificationResources.targetTypeId, input.targetTypeId),
          );

        const legacyResolver = target.legacyGroupIdTemplate
          ? makeLegacyResolver(target.legacyGroupIdTemplate)
          : undefined;

        for (const spec of specs) {
          await provisionGroupsForSpec({
            db: database,
            spec,
            legacyGroupIdFor: legacyResolver,
          });
        }
        // Resources without specs still get tracked (so future spec
        // registrations can bind), but no groups are created for them
        // until at least one spec exists.
        void refreshed;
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

        const removedGroups = await teardownGroupsForResource({
          db: database,
          targetTypeId: input.targetTypeId,
          resourceKey: input.resourceKey,
        });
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
        return { removedGroups };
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

    registerSubscriptionSpec: os.registerSubscriptionSpec.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };
        if (caller.type !== "service" || !caller.pluginId) {
          throw new ORPCError("FORBIDDEN", {
            message: "registerSubscriptionSpec is only callable from a service",
          });
        }
        if (caller.pluginId !== input.ownerPlugin) {
          throw new ORPCError("FORBIDDEN", {
            message: `Plugin ${caller.pluginId} cannot register specs owned by ${input.ownerPlugin}`,
          });
        }

        // The target's owner plugin is guaranteed to have completed
        // its init + afterPluginsReady before this point because the
        // plugin loader derives an init-order edge from each declared
        // subscription spec (`spec.target.ownerPlugin`) to the
        // emitting plugin. If the target is missing here, the
        // emitting plugin failed to declare the spec at register
        // time — surfacing a clear error is the right behavior.
        const [target] = await database
          .select()
          .from(schema.notificationTargets)
          .where(
            eq(schema.notificationTargets.targetTypeId, input.targetTypeId),
          )
          .limit(1);
        if (!target) {
          throw new ORPCError("NOT_FOUND", {
            message: `Target type ${input.targetTypeId} is not registered. Did the emitting plugin declare this spec via env.registerSubscriptionSpecs(...) in its register() block?`,
          });
        }

        await database
          .insert(schema.subscriptionSpecs)
          .values({
            specId: input.specId,
            ownerPlugin: input.ownerPlugin,
            localId: input.localId,
            targetTypeId: input.targetTypeId,
            displayTitle: input.display.title,
            displayDescription: input.display.description,
            displayIconName: input.display.iconName,
          })
          .onConflictDoUpdate({
            target: [schema.subscriptionSpecs.specId],
            set: {
              ownerPlugin: input.ownerPlugin,
              localId: input.localId,
              targetTypeId: input.targetTypeId,
              displayTitle: input.display.title,
              displayDescription: input.display.description,
              displayIconName: input.display.iconName,
            },
          });

        const [spec] = await database
          .select()
          .from(schema.subscriptionSpecs)
          .where(eq(schema.subscriptionSpecs.specId, input.specId))
          .limit(1);
        if (spec) {
          await provisionGroupsForSpec({
            db: database,
            spec,
            legacyGroupIdFor: target.legacyGroupIdTemplate
              ? makeLegacyResolver(target.legacyGroupIdTemplate)
              : undefined,
          });
        }
        return { success: true };
      },
    ),

    listSubscriptionSpecs: os.listSubscriptionSpecs.handler(async () => {
      const rows = await database.select().from(schema.subscriptionSpecs);
      return rows.map((row) => ({
        specId: row.specId,
        ownerPlugin: row.ownerPlugin,
        localId: row.localId,
        targetTypeId: row.targetTypeId,
        display: {
          title: row.displayTitle,
          description: row.displayDescription,
          iconName: row.displayIconName ?? undefined,
        },
      }));
    }),

    resolveSubscriptionInheritance:
      os.resolveSubscriptionInheritance.handler(async ({ input }) => {
        // Structural read - same answer for every user (per-user subscribed
        // flags stay in getMySubscriptionStatus). Resolves purely from
        // durable tables (subscription_specs, notification_resource_parents,
        // notification_resources), so every pod returns the same result.
        const specs = await database
          .select()
          .from(schema.subscriptionSpecs)
          .where(
            eq(schema.subscriptionSpecs.targetTypeId, input.targetTypeId),
          );
        if (specs.length === 0) return [];

        const perSpec = await Promise.all(
          specs.map(async (spec) => ({
            spec,
            inherited: await resolveInheritedGroups({
              db: database,
              spec,
              resourceKey: input.resourceKey,
            }),
          })),
        );

        // Batch-load parent display labels for every distinct parent
        // (targetTypeId, resourceKey) pair referenced by any spec.
        const seenPair = new Set<string>();
        const parentTargetTypeIds = new Set<string>();
        const parentResourceKeys = new Set<string>();
        for (const { inherited } of perSpec) {
          for (const g of inherited) {
            const key = `${g.parentTargetTypeId} ${g.parentResourceKey}`;
            if (seenPair.has(key)) continue;
            seenPair.add(key);
            parentTargetTypeIds.add(g.parentTargetTypeId);
            parentResourceKeys.add(g.parentResourceKey);
          }
        }

        const labelByPair = new Map<string, string>();
        if (seenPair.size > 0) {
          const rows = await database
            .select({
              targetTypeId: schema.notificationResources.targetTypeId,
              resourceKey: schema.notificationResources.resourceKey,
              displayLabel: schema.notificationResources.displayLabel,
            })
            .from(schema.notificationResources)
            .where(
              and(
                inArray(
                  schema.notificationResources.targetTypeId,
                  [...parentTargetTypeIds],
                ),
                inArray(
                  schema.notificationResources.resourceKey,
                  [...parentResourceKeys],
                ),
              ),
            );
          for (const row of rows) {
            labelByPair.set(
              `${row.targetTypeId} ${row.resourceKey}`,
              row.displayLabel,
            );
          }
        }

        return perSpec.map(({ spec, inherited }) => ({
          specId: spec.specId,
          groupId: deriveGroupId({
            ownerPlugin: spec.ownerPlugin,
            localId: spec.localId,
            resourceKey: input.resourceKey,
          }),
          inheritance: inherited.map((g) => ({
            groupId: g.groupId,
            // Fall back to the raw key so a row never renders "undefined"
            // if the parent resource label is momentarily missing.
            label:
              labelByPair.get(
                `${g.parentTargetTypeId} ${g.parentResourceKey}`,
              ) ?? g.parentResourceKey,
          })),
        }));
      }),

    notifyForSubscription: os.notifyForSubscription.handler(
      async ({ input, context }) => {
        const caller = context.user as { type: string; pluginId?: string };

        const [spec] = await database
          .select()
          .from(schema.subscriptionSpecs)
          .where(eq(schema.subscriptionSpecs.specId, input.specId))
          .limit(1);
        if (!spec) {
          throw new ORPCError("NOT_FOUND", {
            message: `Subscription spec ${input.specId} is not registered`,
          });
        }
        // Authorization:
        // - SERVICE callers are trusted but may dispatch ONLY under their own
        //   spec (a plugin cannot notify under another plugin's spec).
        // - USER / APPLICATION callers (e.g. an automation's `runAs` service
        //   account) are authorized by the `notification.send` access rule,
        //   enforced by autoAuthMiddleware before this handler runs; the
        //   spec-ownership rule does not apply to them (they own no specs).
        if (
          caller.type === "service" &&
          (!caller.pluginId || spec.ownerPlugin !== caller.pluginId)
        ) {
          throw new ORPCError("FORBIDDEN", {
            message: `Plugin ${caller.pluginId ?? "(unknown)"} cannot dispatch under spec ${input.specId} (owned by ${spec.ownerPlugin})`,
          });
        }

        // Validate every resourceKey is a known resource of the spec's
        // target. Unknown keys = drift (resource was never pushed) and
        // would silently produce zero subscribers.
        const known = await database
          .select({ resourceKey: schema.notificationResources.resourceKey })
          .from(schema.notificationResources)
          .where(
            and(
              eq(
                schema.notificationResources.targetTypeId,
                spec.targetTypeId,
              ),
              inArray(
                schema.notificationResources.resourceKey,
                input.resourceKeys,
              ),
            ),
          );
        const knownSet = new Set(known.map((k) => k.resourceKey));
        const missing = input.resourceKeys.filter((k) => !knownSet.has(k));
        if (missing.length > 0) {
          throw new ORPCError("NOT_FOUND", {
            message: `Resources not registered for target ${spec.targetTypeId}: ${missing.join(", ")}`,
          });
        }

        // External-audience fan-out (e.g. status-page email subscribers). Runs
        // ONCE per notification, independent of the auth-user recipient set below
        // (so it still fires when there are zero in-app subscribers). Errors are
        // contained inside the sinks; awaited here for deterministic ordering.
        await dispatchToAudienceSinks({ spec, input });

        // groupId -> the dispatched resourceKey(s) it delivers for.
        const resourceKeysByGroupId = new Map<string, Set<string>>();
        const linkGroup = (groupId: string, rk: string) => {
          const keys = resourceKeysByGroupId.get(groupId) ?? new Set<string>();
          keys.add(rk);
          resourceKeysByGroupId.set(groupId, keys);
        };

        // Primary group ids — one per resourceKey.
        const primaryGroupIds = input.resourceKeys.map((rk) => {
          const groupId = deriveGroupId({
            ownerPlugin: spec.ownerPlugin,
            localId: spec.localId,
            resourceKey: rk,
          });
          linkGroup(groupId, rk);
          return groupId;
        });

        // Inherited group ids: walk parent edges for each resourceKey,
        // map parent targets to same-plugin specs.
        const inheritedGroupIds = new Set<string>();
        for (const rk of input.resourceKeys) {
          const parts = await resolveInheritedGroupIds({
            db: database,
            spec,
            resourceKey: rk,
          });
          for (const gid of parts) {
            inheritedGroupIds.add(gid);
            linkGroup(gid, rk);
          }
        }

        const allGroupIds = [...primaryGroupIds, ...inheritedGroupIds];

        // (userId, groupId) is the subscriptions PK, so DISTINCT is a no-op
        // here; kept for parity with the previous distinct-user read.
        const subscriptions = await database
          .selectDistinct({
            userId: schema.notificationSubscriptions.userId,
            groupId: schema.notificationSubscriptions.groupId,
          })
          .from(schema.notificationSubscriptions)
          .where(
            inArray(
              schema.notificationSubscriptions.groupId,
              allGroupIds,
            ),
          );

        // Which dispatched resource(s) each subscriber is reached through
        // (its direct group, or a parent group it inherits from), so the
        // read-access filter below asks about exactly those resources.
        const excluded = new Set(input.excludeUserIds);
        const viaResourceKeys = new Map<string, Set<string>>();
        for (const sub of subscriptions) {
          if (excluded.has(sub.userId)) continue;
          const keys = viaResourceKeys.get(sub.userId) ?? new Set<string>();
          for (const rk of resourceKeysByGroupId.get(sub.groupId) ?? []) {
            keys.add(rk);
          }
          viaResourceKeys.set(sub.userId, keys);
        }

        // Drop subscribers who can no longer read the resource (e.g. it was
        // made private, or they subscribed before access was enforced). The
        // resolver is contributed by the target's owning plugin; ungoverned
        // targets keep every subscriber.
        const recipients = await filterRecipientsByReadAccess({
          targetTypeId: spec.targetTypeId,
          viaResourceKeys,
          resolver: getResourceAccessResolver(spec.targetTypeId),
          onError: logAccessResolverError,
        });

        if (recipients.length === 0) {
          return { notifiedCount: 0 };
        }

        const {
          title,
          body,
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
        }));
        const inserted = await database
          .insert(schema.notifications)
          .values(notificationValues)
          .returning({
            id: schema.notifications.id,
            userId: schema.notifications.userId,
          });

        await Promise.all(
          recipients.map((userId) => cache.invalidateForUser(userId)),
        );

        for (const notification of inserted) {
          void signalService.sendToUser(
            NOTIFICATION_RECEIVED,
            notification.userId,
            {
              id: notification.id,
              title,
              body,
              importance: importance ?? "info",
            },
          );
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
            recipients,
            notificationIds: notificationIdByUser,
            preparedConfigs,
            thread:
              input.thread && collapseKey
                ? { key: collapseKey, event: input.thread.event }
                : undefined,
            acknowledge: input.acknowledge,
          });

          for (const userId of recipients) {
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
                  importance: importance ?? "info",
                },
                preparedConfigs,
                qualifiedAction,
                qualifiedSubjects,
                rich: {
                  source: spec.displayTitle,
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
        return { notifiedCount: recipients.length };
      },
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
        const contact = resolveContact({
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
        const strategyConfig = await strategyService.getStrategyConfig(
          strategy.qualifiedId
        );
        if (!strategyConfig) {
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: "Strategy not configured",
          });
          continue;
        }

        // Get layout config if supported
        const layoutConfig = await strategyService.getLayoutConfig(
          strategy.qualifiedId
        );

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
        const sendContext: NotificationSendContext<unknown, unknown, unknown> =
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
            success: result.success,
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

        const strategyConfig = await strategyService.getStrategyConfig(
          strategy.qualifiedId,
        );
        if (!strategyConfig) {
          results.push({
            strategyId: strategy.qualifiedId,
            success: false,
            error: "Strategy not configured",
          });
          continue;
        }

        const layoutConfig = await strategyService.getLayoutConfig(
          strategy.qualifiedId,
        );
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

        const sendContext: NotificationSendContext<unknown, unknown, unknown> = {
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
            success: result.success,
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

      const result = await Promise.all(
        strategies.map(async (strategy) => {
          // Get meta-config (enabled state)
          const meta = await strategyService.getStrategyMeta(
            strategy.qualifiedId
          );

          // Get redacted config (secrets stripped for frontend)
          const config = await strategyService.getStrategyConfigRedacted(
            strategy.qualifiedId
          );

          // Get redacted layout config (if strategy supports it)
          const layoutConfig = await strategyService.getLayoutConfigRedacted(
            strategy.qualifiedId
          );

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
            displayName: strategy.displayName,
            description: strategy.description,
            icon: strategy.icon,
            ownerPluginId: strategy.ownerPluginId,
            contactResolution: strategy.contactResolution as {
              type:
                | "auth-email"
                | "auth-provider"
                | "user-config"
                | "oauth-link";
              provider?: string;
              field?: string;
            },
            requiresUserConfig,
            requiresOAuthLink,
            configSchema,
            userConfigSchema,
            layoutConfigSchema,
            enabled: meta.enabled,
            config: config as Record<string, unknown> | undefined,
            layoutConfig: layoutConfig as Record<string, unknown> | undefined,
            adminInstructions: strategy.adminInstructions,
          };
        })
      );

      return result;
    }),

    updateDeliveryStrategy: os.updateDeliveryStrategy.handler(
      async ({ input }) => {
        const { strategyId, enabled, config, layoutConfig } = input;

        const strategy = strategyRegistry.getStrategy(strategyId);
        if (!strategy) {
          throw new ORPCError("NOT_FOUND", {
            message: `Strategy not found: ${strategyId}`,
          });
        }

        // Update meta-config (enabled state)
        await strategyService.setStrategyMeta(strategyId, { enabled });

        // Update config if provided
        if (config !== undefined) {
          await strategyService.setStrategyConfig(strategyId, config);
        }

        // Update layout config if provided
        if (layoutConfig !== undefined && strategy.layoutConfig) {
          await strategyService.setLayoutConfig(strategyId, layoutConfig);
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

        // Get user's preferences (redacted - no secrets)
        const userPrefs = await strategyService.getAllUserPreferencesRedacted(
          userId
        );
        const prefsMap = new Map(
          userPrefs.map((p) => [p.strategyId, p.preference])
        );

        // Get enabled strategies only
        const enabledStrategies = await Promise.all(
          strategies.map(async (strategy) => {
            const meta = await strategyService.getStrategyMeta(
              strategy.qualifiedId
            );
            return { strategy, enabled: meta.enabled };
          })
        );

        const result = enabledStrategies
          .filter((s) => s.enabled)
          .map(({ strategy }) => {
            const pref = prefsMap.get(strategy.qualifiedId);

            // Determine if channel is configured (ready to send)
            let isConfigured = false;
            const resType = strategy.contactResolution.type;

            switch (resType) {
              case "auth-email":
              case "auth-provider": {
                // These just need user's email - always configured
                isConfigured = true;
                break;
              }
              case "oauth-link": {
                // Need to be linked
                isConfigured = !!pref?.linkedAt;
                break;
              }
              case "user-config": {
                // Need user to provide config
                isConfigured = !!pref?.userConfig;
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

            return {
              strategyId: strategy.qualifiedId,
              displayName: strategy.displayName,
              description: strategy.description,
              icon: strategy.icon,
              contactResolution: {
                type: resType,
              },
              enabled: pref?.enabled ?? true,
              isConfigured,
              linkedAt: pref?.linkedAt ? new Date(pref.linkedAt) : undefined,
              userConfigSchema,
              userConfig: pref?.userConfig,
              userInstructions: strategy.userInstructions,
            };
          });

        return result;
      }
    ),

    setUserDeliveryPreference: os.setUserDeliveryPreference.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId, enabled, userConfig } = input;

        const strategy = strategyRegistry.getStrategy(strategyId);
        if (!strategy) {
          throw new ORPCError("NOT_FOUND", {
            message: `Strategy not found: ${strategyId}`,
          });
        }

        await strategyService.setUserPreference(userId, strategyId, {
          enabled,
          userConfig: userConfig as Record<string, unknown> | undefined,
        });
      }
    ),

    getDeliveryOAuthUrl: os.getDeliveryOAuthUrl.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId, returnUrl } = input;

        const strategy = strategyRegistry.getStrategy(strategyId);
        if (!strategy) {
          throw new ORPCError("NOT_FOUND", {
            message: `Strategy not found: ${strategyId}`,
          });
        }

        if (!strategy.oauth) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Strategy ${strategyId} does not support OAuth`,
          });
        }

        // Get strategy config to pass to OAuth functions
        const strategyConfig = await strategyService.getStrategyConfig(
          strategyId
        );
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

        // Call OAuth config functions with strategy config
        const clientId = strategy.oauth.clientId(strategyConfig);
        const authorizationUrl =
          strategy.oauth.authorizationUrl(strategyConfig);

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

        const strategy = strategyRegistry.getStrategy(strategyId);
        if (!strategy) {
          throw new ORPCError("NOT_FOUND", {
            message: `Strategy not found: ${strategyId}`,
          });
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
          if (!strategyRegistry.getStrategy(channel.strategyId)) {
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
        channelName:
          strategyRegistry.getStrategy(identity.strategyQualifiedId)
            ?.displayName ?? identity.strategyQualifiedId,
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

    getChatLinkRequest: os.getChatLinkRequest.handler(async ({ input }) => {
      const request = await interactionStore.getLinkRequest({ id: input.id });
      if (!request || request.expiresAt <= new Date()) return null;
      return {
        id: request.id,
        strategyId: request.strategyQualifiedId,
        channelName:
          strategyRegistry.getStrategy(request.strategyQualifiedId)
            ?.displayName ?? request.strategyQualifiedId,
        externalUserId: request.externalUserId,
        displayName: request.displayName,
        expiresAt: request.expiresAt,
      };
    }),

    confirmChatLink: os.confirmChatLink.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      const request = await interactionStore.getLinkRequest({ id: input.id });
      if (!request || request.expiresAt <= new Date()) {
        return { status: "expired" as const };
      }
      const linked = await interactionStore.linkIdentity({
        strategyQualifiedId: request.strategyQualifiedId,
        externalUserId: request.externalUserId,
        userId,
        displayName: request.displayName,
      });
      if (!linked.ok) return { status: "linked-to-other-user" as const };
      await interactionStore.deleteLinkRequest({ id: request.id });
      return { status: "linked" as const };
    }),

    sendTestNotification: os.sendTestNotification.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const { strategyId } = input;

        const strategy = strategyRegistry.getStrategy(strategyId);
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
        const contact = resolveContact({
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
        const strategyConfig = await strategyService.getStrategyConfig(
          strategyId
        );
        if (!strategyConfig) {
          return {
            success: false,
            error: "Channel not configured by administrator",
          };
        }

        const layoutConfig = await strategyService.getLayoutConfig(strategyId);

        // Build test notification that exercises the rich surface of the
        // channel (title, markdown, fields, source, link button, timestamp).
        const baseUrl = process.env.BASE_URL;
        const settingsPath = resolveRoute(notificationRoutes.routes.settings);
        const testNotification: NotificationPayload = {
          title: "🧪 Test Notification",
          body: `This is a **test notification** from Checkstack!\n\nIf you're seeing this, your *${strategy.displayName}* channel is working correctly.\n\n✅ Markdown formatting\n✅ Emoji support\n✅ Action buttons (below)`,
          importance: "info",
          action: {
            label: "Open notification settings",
            url: baseUrl
              ? `${baseUrl.replace(/\/$/, "")}${settingsPath}`
              : settingsPath,
          },
          fields: [
            { name: "Channel", value: strategy.displayName, inline: true },
            { name: "Status", value: "Working", inline: true },
          ],
          source: "Test notification",
          timestamp: new Date().toISOString(),
          type: "notification",
        };

        // Migrate-then-validate the stored per-strategy userConfig against the
        // strategy's own schema before handing it to send().
        const userConfig = await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: pref?.userConfig,
        });

        // Build send context
        const sendContext: NotificationSendContext<unknown, unknown, unknown> =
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
          return { success: result.success, error: result.error };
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

export type NotificationRouter = ReturnType<typeof createNotificationRouter>;
