import { DIGEST_MAX_ITEMS, buildDigestPlainPayload, type ErasedNotificationSendContext, type NotificationDeliveryResult, type NotificationDigest, type NotificationDigestReason, type NotificationFailureKind, type NotificationPayload, type NotificationStrategyRegistry, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import {
  extractErrorMessage,
  resolveRoute,
  resolveText,
  type Logger,
} from "@checkstack/common";
import { type RpcClient, type SafeDatabase } from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  bodyWithTimes,
  notificationRoutes,
  type ChannelFilter,
  type NotificationDetails,
} from "@checkstack/notification-common";
import type * as schema from "./schema";
import type { AcknowledgeActionRegistry } from "./acknowledge-actions";
import {
  dispatchWithAttempt,
  recordDeliveryAttempt,
  type DispatchAttemptHookSink,
} from "./delivery-attempts";
import {
  effectiveFilter,
  needsEarlierImportance,
  passesChannelFilter,
} from "./channel-filter";
import { decideDelivery, type HeldBy } from "./delivery-schedule";
import {
  channelPrefsFor,
  scheduleForUser,
  type DigestStore,
  type HeldItem,
  type ScheduleStore,
  type ThreadRoot,
  type ThreadStore,
  type UserSchedule,
} from "./delivery-stores";
import {
  INTERACTION_ACTION_TTL_MS,
  type InteractionStore,
} from "./interaction-stores";
import { resolveContact } from "./resolve-contact";
import { prepareAckParams } from "./ack-params";
import { resolveStrategyUserConfig } from "./resolve-user-config";
import type { StrategyService } from "./strategy-service";
import { HeldNotificationPayloadSchema } from "./held-payload";
import {
  planRetry,
  type DeliveryRetry,
  type EnqueueDeliveryRetry,
} from "./delivery-retry";

/** The RECIPIENT-INDEPENDENT config of one strategy, resolved once per fan-out. */
export interface PreparedStrategyConfig {
  strategyConfig: unknown;
  layoutConfig: unknown;
}

export interface FanOutThread {
  /** The notification `collapseKey` the thread is keyed on. */
  key: string;
  event: "start" | "update" | "resolve";
}

export interface FanOutAcknowledge {
  actionId: string;
  params: Record<string, unknown>;
}

/** Everything a fan-out needs per recipient, loaded in a few set-based queries. */
export interface FanOutContext {
  schedules: Map<string, UserSchedule>;
  /** userId -> strategyQualifiedId -> stored thread root. */
  roots: Map<string, Map<string, ThreadRoot>>;
  thread?: FanOutThread;
  /** What the message asks somebody to take care of. */
  acknowledge?: FanOutAcknowledge;
  /** strategyQualifiedId -> userId -> button handle. */
  ackHandles: Map<string, Map<string, string>>;
  ackLabel?: string;
  /** strategyQualifiedId -> userId -> contact, for personal (identity) channels. */
  identityContacts: Map<string, Map<string, string>>;
  /** The people's channel choices could not be read: nothing is held back. */
  filtersUnknown?: boolean;
}

/** Resolves proven personal addresses (the identity service's `contactsFor`). */
export type IdentityContactResolver = (args: {
  strategy: RegisteredNotificationStrategy;
  userIds: string[];
}) => Promise<Map<string, string>>;

export interface ExternalDeliveryDeps {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  strategyRegistry: NotificationStrategyRegistry;
  strategyService: StrategyService;
  rpcApi: RpcClient;
  schedule: ScheduleStore;
  digests: DigestStore;
  threads: ThreadStore;
  interactions: InteractionStore;
  acknowledgeActions: AcknowledgeActionRegistry;
  getDispatchHookSink: () => DispatchAttemptHookSink | undefined;
  /** Public base URL (absolute links), when configured. */
  getBaseUrl: () => string | undefined;
  /** Personal channel addresses; without it identity channels reach nobody. */
  identityContacts?: IdentityContactResolver;
  /** Queues another send of a retryable failure; without it a failure is final. */
  enqueueRetry?: EnqueueDeliveryRetry;
  now?: () => Date;
}

/** Shown to the person and to admins in the delivery log. */
export const UNREADABLE_USER_CONFIG =
  "The saved settings of this channel are not valid. Open the notification settings and save the channel again.";

type RichExtras = Pick<
  NotificationPayload,
  "source" | "fields" | "imageUrl" | "timestamp"
>;

const IMPORTANCE_RANK = { info: 0, warning: 1, critical: 2 } as const;

function maxImportance({
  items,
}: {
  items: Array<{ importance: "info" | "warning" | "critical" }>;
}): "info" | "warning" | "critical" {
  let best: "info" | "warning" | "critical" = "info";
  for (const item of items) {
    if (IMPORTANCE_RANK[item.importance] > IMPORTANCE_RANK[best]) {
      best = item.importance;
    }
  }
  return best;
}

function digestReason({ items }: { items: HeldItem[] }): NotificationDigestReason {
  const heldBy = new Set<HeldBy>(items.map((i) => i.heldBy));
  if (heldBy.has("daily")) return "daily";
  if (heldBy.has("hourly")) return "hourly";
  return "quiet-hours-ended";
}

/** Outcome of delivering one (user, channel) digest, for the flush loop. */
export type DigestDeliveryOutcome =
  | { outcome: "delivered" }
  | { outcome: "dropped"; reason: string }
  | {
      outcome: "failed";
      error: string;
      /** How the channel classified it; see `NotificationFailureKind`. */
      failure?: NotificationFailureKind;
      retryAfterMs?: number;
    };

/**
 * The external-channel delivery orchestration of `notifyFollowers`:
 * schedule (quiet hours / digest hold), thread replies and interactive buttons,
 * then the actual `strategy.send`. One instance per backend; all state is in
 * Postgres through the injected stores, so every pod decides the same way.
 */
export function createExternalDelivery(deps: ExternalDeliveryDeps) {
  const {
    database,
    logger,
    strategyRegistry,
    strategyService,
    rpcApi,
    schedule,
    digests,
    threads,
    interactions,
    acknowledgeActions,
    getDispatchHookSink,
    getBaseUrl,
    identityContacts,
    enqueueRetry,
  } = deps;

  /**
   * The contact of one user on one channel: the proven personal identity for
   * `identity` channels (from the batch-loaded map when there is one),
   * otherwise the stored contact settings.
   */
  const contactFor = async ({
    strategy,
    userId,
    userEmail,
    userPreference,
    loaded,
  }: {
    strategy: RegisteredNotificationStrategy;
    userId: string;
    userEmail: string | undefined;
    userPreference: Parameters<typeof resolveContact>[0]["userPreference"];
    loaded?: Map<string, Map<string, string>>;
  }): Promise<string | undefined> => {
    if (strategy.contactResolution.type !== "identity") {
      return resolveContact({ strategy, userId, userEmail, userPreference });
    }
    const batch = loaded?.get(strategy.qualifiedId);
    if (batch) return batch.get(userId);
    if (!identityContacts) return undefined;
    const contacts = await identityContacts({ strategy, userIds: [userId] });
    return contacts.get(userId);
  };
  const clock = deps.now ?? (() => new Date());

  /**
   * Whether what the person chose for this channel (or its default) lets the
   * message through. A message held back is not a delivery: nothing is recorded
   * and nothing is held for a digest. When it cannot be told, it goes out.
   */
  const wantsMessage = async ({
    strategy,
    stored,
    notificationId,
    message,
  }: {
    strategy: RegisteredNotificationStrategy;
    stored: ChannelFilter | undefined;
    notificationId: string;
    message: Pick<NotificationPayload, "urgency" | "onCall" | "stage" | "importance">;
  }): Promise<boolean> => {
    const check = {
      filter: effectiveFilter({ strategy, stored }),
      onCall: message.urgency === "page" || message.onCall === true,
      stage: message.stage,
      importance: message.importance,
    } as const;
    let earlierImportance: NotificationPayload["importance"] | undefined;
    if (needsEarlierImportance(check)) {
      try {
        earlierImportance = await schedule.peakImportance({ notificationId });
      } catch (error) {
        logger.warn(
          `[external-delivery] Could not read what came before ${notificationId}: ${extractErrorMessage(error)}`,
        );
      }
    }
    return passesChannelFilter({ ...check, earlierImportance });
  };

  /**
   * Whether somebody took care of the alert behind a message meanwhile, so
   * sending it now would only call people to something that is over. Read from
   * the owning plugin at send time. When that cannot be told, it is sent.
   */
  const isHandled = async ({
    acknowledge,
  }: {
    acknowledge: FanOutAcknowledge | undefined;
  }): Promise<boolean> => {
    if (!acknowledge) return false;
    try {
      const action = acknowledgeActions.get(acknowledge.actionId);
      if (!action?.isStillNeeded) return false;
      const parsed = prepareAckParams({ action, params: acknowledge.params });
      return parsed.ok && !(await action.isStillNeeded({ params: parsed.params }));
    } catch (error) {
      logger.warn(
        `[external-delivery] Could not tell whether ${acknowledge.actionId} is still needed: ${extractErrorMessage(error)}`,
      );
      return false;
    }
  };

  /**
   * Load the per-recipient inputs of one fan-out in set-based queries: every
   * recipient's schedule (2 queries), the thread roots (1 query when threaded)
   * and one batched insert of button handles per interactive strategy.
   */
  const prepareFanOut = async ({
    recipients,
    notificationIds,
    preparedConfigs,
    thread,
    acknowledge,
  }: {
    recipients: string[];
    notificationIds: Map<string, string>;
    preparedConfigs: Map<string, PreparedStrategyConfig>;
    thread?: FanOutThread;
    acknowledge?: FanOutAcknowledge;
  }): Promise<FanOutContext> => {
    const context: FanOutContext = {
      schedules: new Map(),
      roots: new Map(),
      thread,
      acknowledge,
      ackHandles: new Map(),
      identityContacts: new Map(),
    };

    // Personal channels: one query per channel for every recipient's address.
    if (identityContacts) {
      for (const strategyQualifiedId of preparedConfigs.keys()) {
        const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyQualifiedId });
        if (strategy?.contactResolution.type !== "identity") continue;
        try {
          context.identityContacts.set(
            strategyQualifiedId,
            await identityContacts({ strategy, userIds: recipients }),
          );
        } catch (error) {
          // Leave it unloaded: contactFor falls back to a per-user lookup.
          logger.error(
            `[external-delivery] Could not load ${strategyQualifiedId} addresses: ${extractErrorMessage(error)}`,
          );
        }
      }
    }
    try {
      context.schedules = await schedule.loadForUsers({ userIds: recipients });
    } catch (error) {
      context.filtersUnknown = true;
      // Without schedules every channel is `instant`: deliver rather than
      // drop a notification because a preference read failed.
      logger.error(
        `[external-delivery] Could not load delivery schedules (delivering instantly): ${extractErrorMessage(error)}`,
      );
    }

    if (thread) {
      try {
        context.roots = await threads.loadRoots({
          threadKey: thread.key,
          userIds: recipients,
        });
      } catch (error) {
        // Threading is an enhancement: without roots every message is a root.
        logger.error(
          `[external-delivery] Could not load thread roots for ${thread.key}: ${extractErrorMessage(error)}`,
        );
      }
    }

    if (acknowledge && thread?.event !== "resolve") {
      const action = acknowledgeActions.get(acknowledge.actionId);
      const parsed = action
        ? prepareAckParams({ action, params: acknowledge.params })
        : undefined;
      if (!action || !parsed?.ok) {
        logger.warn(
          `[external-delivery] Ignoring acknowledge button: ${action ? "invalid params" : `unknown action ${acknowledge.actionId}`}`,
        );
      } else {
        context.ackLabel = action.label === undefined ? undefined : resolveText(action.label);
        const expiresAt = new Date(
          clock().getTime() + INTERACTION_ACTION_TTL_MS,
        );
        for (const [strategyQualifiedId, prepared] of preparedConfigs) {
          const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyQualifiedId });
          if (
            !strategy?.interactions?.isEnabled({
              strategyConfig: prepared.strategyConfig,
            })
          ) {
            continue;
          }
          try {
            const handles = await interactions.createActions({
              actionId: acknowledge.actionId,
              params: parsed.params,
              paramsVersion: parsed.paramsVersion,
              strategyQualifiedId,
              recipients: recipients.map((userId) => ({
                userId,
                notificationId: notificationIds.get(userId) ?? null,
              })),
              expiresAt,
            });
            context.ackHandles.set(strategyQualifiedId, handles);
          } catch (error) {
            logger.error(
              `[external-delivery] Could not create acknowledge handles for ${strategyQualifiedId}: ${extractErrorMessage(error)}`,
            );
          }
        }
      }
    }
    return context;
  };

  /**
   * Deliver one notification to every enabled external channel of one user.
   * Per channel it either sends now (threaded and with buttons when
   * applicable) or holds the notification for a later digest. The channels run
   * side by side, so a slow one never delays the phone call of a page.
   *
   * `failed` lists the channels that could NOT be tried (a database or service
   * error before the send); a send that failed is recorded and retried on its
   * own. `sent` lists the channels that took the message, also those whose
   * outcome is not recorded yet. Rejects when the person cannot be looked up.
   */
  const sendToUserChannels = async ({
    userId,
    notificationId,
    notification,
    preparedConfigs,
    qualifiedAction,
    qualifiedSubjects,
    rich,
    fanOut,
    skip,
  }: {
    userId: string;
    notificationId: string;
    notification: {
      title: string;
      body?: string;
      /** Times, written into the body in this person's time zone. */
      details?: NotificationDetails;
      importance: NotificationPayload["importance"];
      /** The alert type id (e.g. `healthcheck.unhealthy`), when known. */
      alertType?: string;
      /** `page` is never held for quiet hours or digests. Default `normal`. */
      urgency?: "normal" | "page";
      /** About an on-call alert: channels limited to on-call alerts take it. */
      onCall?: boolean;
      /** `over` for a message that says something ended. */
      stage?: NotificationPayload["stage"];
      /** Opaque call flow id for voice channels. */
      callFlowId?: string;
      /** The responsible team, for voice channels. */
      teamId?: string;
      /** Records the message is about, for voice channels; never shown. */
      references?: NotificationPayload["references"];
      /** Time zone of the message's subject, for voice channels. */
      timeZone?: string;
    };
    preparedConfigs: Map<string, PreparedStrategyConfig>;
    qualifiedAction: NotificationPayload["action"];
    qualifiedSubjects: NotificationPayload["subjects"];
    rich?: RichExtras;
    fanOut: FanOutContext;
    /** Channels an earlier, interrupted run already dealt with. */
    skip?: ReadonlySet<string>;
  }): Promise<{
    failed: Array<{ strategyQualifiedId: string; error: string }>;
    sent: string[];
  }> => {
    const authClient = rpcApi.forPlugin(AuthApi);
    const user = await authClient.getUserById({ userId });
    if (!user) return { failed: [], sent: [] };
    // A fan-out resumed after a restart may be late.
    if (await isHandled({ acknowledge: fanOut.acknowledge })) {
      return { failed: [], sent: [] };
    }

    const userSchedule = scheduleForUser({
      schedules: fanOut.schedules,
      userId,
    });
    const body = bodyWithTimes({
      body: notification.body,
      details: notification.details,
      timeZone: userSchedule.quiet.timeZone,
      now: clock(),
    });

    const sent: string[] = [];
    const deliverTo = async (strategy: RegisteredNotificationStrategy): Promise<void> => {
      const prepared = preparedConfigs.get(strategy.qualifiedId);
      if (!prepared || skip?.has(strategy.qualifiedId)) return;
      if (
        notification.alertType !== undefined &&
        strategy.acceptsAlertType?.({ alertType: notification.alertType }) ===
          false
      ) {
        return;
      }
      if (
        !fanOut.filtersUnknown &&
        !(await wantsMessage({
          strategy,
          stored: userSchedule.filters.get(strategy.qualifiedId),
          notificationId,
          message: notification,
        }))
      ) {
        logger.debug(
          `[external-delivery] ${strategy.qualifiedId} does not receive this kind of message, skipping`,
        );
        return;
      }
      const { strategyConfig, layoutConfig } = prepared;

      const pref = await strategyService.getUserPreference(
        userId,
        strategy.qualifiedId,
      );
      if (pref && pref.enabled === false) {
        logger.debug(
          `[external-delivery] User disabled ${strategy.qualifiedId}, skipping`,
        );
        return;
      }

      const contact = await contactFor({
        strategy,
        userId,
        userEmail: user.email,
        userPreference: pref,
        loaded: fanOut.identityContacts,
      });
      if (!contact) {
        logger.debug(
          `[external-delivery] No contact for ${strategy.qualifiedId}, skipping`,
        );
        return;
      }

      const { importance } = notification;
      const payload: NotificationPayload = {
        title: notification.title,
        body,
        importance,
        action: qualifiedAction,
        subjects: qualifiedSubjects,
        ...rich,
        type: "notification",
        ...(notification.alertType ? { alertType: notification.alertType } : {}),
        ...(notification.urgency === "page" ? { urgency: "page" as const } : {}),
        ...(notification.onCall ? { onCall: true } : {}),
        ...(notification.stage ? { stage: notification.stage } : {}),
        ...(notification.callFlowId ? { callFlowId: notification.callFlowId } : {}),
        ...(notification.teamId ? { teamId: notification.teamId } : {}),
        ...(notification.references
          ? { references: notification.references }
          : {}),
        ...(notification.timeZone ? { timeZone: notification.timeZone } : {}),
      };

      // Quiet hours / digest: hold the notification instead of sending.
      const decision = decideDelivery({
        now: clock(),
        importance,
        urgency: notification.urgency ?? "normal",
        quiet: userSchedule.quiet,
        channel: channelPrefsFor({
          schedule: userSchedule,
          strategyQualifiedId: strategy.qualifiedId,
        }),
      });
      if (decision.kind === "hold") {
        await digests.insert({
          item: {
            userId,
            strategyQualifiedId: strategy.qualifiedId,
            notificationId,
            payload: { ...payload },
            importance,
            heldBy: decision.heldBy,
            releaseAt: decision.releaseAt,
          },
        });
        logger.debug(
          `[external-delivery] Held for ${strategy.qualifiedId} (${decision.heldBy}) until ${decision.releaseAt.toISOString()}`,
        );
        return;
      }

      // Thread: reply to the stored root, or become it.
      const root = fanOut.roots.get(userId)?.get(strategy.qualifiedId);
      if (fanOut.thread) {
        payload.thread = {
          event: root
            ? fanOut.thread.event === "start"
              ? "update"
              : fanOut.thread.event
            : "start",
          key: fanOut.thread.key,
          ...(root ? { root } : {}),
        };
      }
      // Interactive button.
      const ackHandle = fanOut.ackHandles
        .get(strategy.qualifiedId)
        ?.get(userId);
      if (ackHandle) {
        payload.interactive = {
          acknowledge: {
            actionId: ackHandle,
            ...(fanOut.ackLabel ? { label: fanOut.ackLabel } : {}),
          },
        };
      }

      let userConfig: unknown;
      try {
        userConfig = await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: pref?.userConfig,
        });
      } catch (error) {
        // Trying again cannot help: report it where the person's other
        // deliveries are listed.
        logger.warn(
          `[external-delivery] The settings of ${userId} for ${strategy.qualifiedId} are not valid: ${extractErrorMessage(error)}`,
        );
        await recordDeliveryAttempt({
          database,
          logger,
          row: {
            notificationId,
            strategyQualifiedId: strategy.qualifiedId,
            status: "failure",
            errorMessage: UNREADABLE_USER_CONFIG,
            durationMs: 0,
          },
        });
        return;
      }
      // Erased context: the registered strategy's `send` parses each config
      // through the strategy's own schema before its typed `send` runs.
      const sendContext: ErasedNotificationSendContext = {
        user: {
          userId: user.id,
          email: user.email,
          displayName: user.name ?? undefined,
        },
        contact,
        notificationId,
        notification: payload,
        strategyConfig,
        userConfig,
        layoutConfig,
        logger,
      };

      const result = await sendAndSettle({
        strategy,
        sendContext,
        retry: {
          kind: "user",
          userId,
          strategyQualifiedId: strategy.qualifiedId,
          notificationId,
          payload,
          sent: 1,
          ...(fanOut.thread ? { threadKey: fanOut.thread.key } : {}),
          ...(fanOut.acknowledge ? { acknowledge: fanOut.acknowledge } : {}),
        },
      });
      if (result.ok) sent.push(strategy.qualifiedId);
    };

    const failed: Array<{ strategyQualifiedId: string; error: string }> = [];
    await Promise.all(
      strategyRegistry.getStrategies().map(async (strategy) => {
        try {
          await deliverTo(strategy);
        } catch (error) {
          // One channel never stops the others.
          logger.error(
            `[external-delivery] Could not send via ${strategy.qualifiedId}:`,
            error,
          );
          failed.push({
            strategyQualifiedId: strategy.qualifiedId,
            error: extractErrorMessage(error),
          });
        }
      }),
    );
    return { failed, sent };
  };

  /**
   * One send of a person's delivery: queue the next send of a retryable failure,
   * record the outcome and remember the thread root. In that order, because a
   * resumed fan-out leaves a channel with a recorded attempt alone.
   */
  const sendAndSettle = async ({
    strategy,
    sendContext,
    retry,
  }: {
    strategy: RegisteredNotificationStrategy;
    sendContext: ErasedNotificationSendContext;
    /** This send, as a retry would repeat it. */
    retry: Extract<DeliveryRetry, { kind: "user" }>;
  }): Promise<NotificationDeliveryResult> => {
    const result = await dispatchWithAttempt({
      database,
      logger,
      strategy,
      sendContext,
      notificationId: retry.notificationId,
      hookSink: getDispatchHookSink(),
      ...(enqueueRetry ? { sent: retry.sent } : {}),
      beforeRecord: async ({ result: outcome }) => {
        const plan = planRetry({ result: outcome, sent: retry.sent });
        if (!plan || !enqueueRetry) return;
        await enqueueRetry({
          data: { ...retry, sent: retry.sent + 1 },
          delaySeconds: plan.delaySeconds,
        });
      },
    });
    await rememberThreadRoot({
      threadKey: retry.threadKey,
      strategyQualifiedId: strategy.qualifiedId,
      userId: retry.userId,
      result,
      hadRoot: sendContext.notification.thread?.root !== undefined,
    });
    return result;
  };

  /**
   * Send a failed delivery again. The channel is resolved from scratch
   * (settings and addresses may have changed), and a message a newer one of the
   * same thread has overtaken is dropped: "down" must not arrive after
   * "recovered".
   */
  const retryDelivery = async ({
    data,
  }: {
    data: Extract<DeliveryRetry, { kind: "user" }>;
  }): Promise<void> => {
    const { userId, strategyQualifiedId, notificationId, threadKey } = data;
    const resolved = await resolveRecipient({ userId, strategyQualifiedId });
    if ("dropped" in resolved) {
      logger.debug(
        `[external-delivery] Not retrying ${strategyQualifiedId} for ${userId}: ${resolved.dropped}`,
      );
      return;
    }
    if (
      threadKey !== undefined &&
      (await threads.hasNewerMessage({ threadKey, userId, notificationId }))
    ) {
      logger.debug(
        `[external-delivery] Not retrying ${notificationId} on ${strategyQualifiedId}: a newer message of ${threadKey} replaced it`,
      );
      return;
    }
    if (await isHandled({ acknowledge: data.acknowledge })) {
      logger.debug(
        `[external-delivery] Not retrying ${notificationId} on ${strategyQualifiedId}: somebody took care of it`,
      );
      return;
    }
    const { strategy, sendContext } = resolved;
    // The choice may have changed since the first send.
    let stored: ChannelFilter | undefined;
    let known = true;
    try {
      const schedules = await schedule.loadForUsers({ userIds: [userId] });
      stored = scheduleForUser({ schedules, userId }).filters.get(strategyQualifiedId);
    } catch (error) {
      known = false;
      logger.warn(
        `[external-delivery] Could not read the channel choice of ${userId}: ${extractErrorMessage(error)}`,
      );
    }
    if (
      known &&
      !(await wantsMessage({ strategy, stored, notificationId, message: data.payload }))
    ) {
      logger.debug(
        `[external-delivery] Not retrying ${notificationId} on ${strategyQualifiedId}: the channel no longer receives it`,
      );
      return;
    }
    await sendAndSettle({
      strategy,
      sendContext: { ...sendContext, notificationId, notification: data.payload },
      retry: data,
    });
  };

  /** Persist the root a send established; keep a live thread from being pruned. */
  const rememberThreadRoot = async ({
    threadKey,
    strategyQualifiedId,
    userId,
    result,
    hadRoot,
  }: {
    threadKey: string | undefined;
    strategyQualifiedId: string;
    userId: string;
    result: NotificationDeliveryResult;
    hadRoot: boolean;
  }): Promise<void> => {
    if (!threadKey || !result.ok) return;
    try {
      if (result.threadRoot) {
        await threads.saveRoot({
          threadKey,
          strategyQualifiedId,
          userId,
          root: result.threadRoot,
        });
      } else if (hadRoot) {
        await threads.touch({ threadKey, strategyQualifiedId, userId });
      }
    } catch (error) {
      logger.error(
        `[external-delivery] Could not store thread root for ${strategyQualifiedId}: ${extractErrorMessage(error)}`,
      );
    }
  };

  /**
   * One person's channel as it is NOW: the configured strategy and everything a
   * send needs but the message, or why nothing can be sent.
   */
  const resolveRecipient = async ({
    userId,
    strategyQualifiedId,
  }: {
    userId: string;
    strategyQualifiedId: string;
  }): Promise<
    | { dropped: string }
    | {
        strategy: RegisteredNotificationStrategy;
        sendContext: Omit<ErasedNotificationSendContext, "notification">;
      }
  > => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyQualifiedId });
    if (!strategy) return { dropped: "channel removed" };

    const meta = await strategyService.getStrategyMeta(strategyQualifiedId);
    if (!meta.enabled) return { dropped: "channel disabled" };
    const strategyConfig =
      await strategyService.getStrategyConfig({ strategy });
    if (!strategyConfig) return { dropped: "channel not configured" };
    const layoutConfig =
      await strategyService.getLayoutConfig({ strategy });

    const pref = await strategyService.getUserPreference(
      userId,
      strategyQualifiedId,
    );
    if (pref && pref.enabled === false) {
      return { dropped: "user disabled the channel" };
    }
    const user = await rpcApi.forPlugin(AuthApi).getUserById({ userId });
    if (!user) return { dropped: "user not found" };
    const contact = await contactFor({
      strategy,
      userId,
      userEmail: user.email,
      userPreference: pref,
    });
    if (!contact) return { dropped: "no contact" };
    const userConfig = await resolveStrategyUserConfig({
      userConfigSchema: strategy.userConfig,
      storedUserConfig: pref?.userConfig,
    });
    return {
      strategy,
      // Erased context, parsed by the registered strategy's `send`/`sendDigest`.
      sendContext: {
        user: {
          userId: user.id,
          email: user.email,
          displayName: user.name ?? undefined,
        },
        contact,
        strategyConfig,
        userConfig,
        layoutConfig,
        logger,
      },
    };
  };

  /**
   * Deliver ONE digest: every claimed item of a (user, channel), as one message.
   * Resolves the channel from scratch (settings may have changed while held).
   */
  const deliverDigest = async ({
    userId,
    strategyQualifiedId,
    items,
  }: {
    userId: string;
    strategyQualifiedId: string;
    items: HeldItem[];
  }): Promise<DigestDeliveryOutcome> => {
    const resolved = await resolveRecipient({ userId, strategyQualifiedId });
    if ("dropped" in resolved) {
      return { outcome: "dropped", reason: resolved.dropped };
    }
    const { strategy } = resolved;
    const { user, contact, strategyConfig, userConfig, layoutConfig } =
      resolved.sendContext;

    const digest = buildDigest({ items, now: clock() });
    if (digest.items.length === 0) {
      // Every held row was unreadable (logged in buildDigest): never send an
      // empty or malformed digest.
      return { outcome: "dropped", reason: "no readable held notification" };
    }
    const sendContext: ErasedNotificationSendContext = {
      ...resolved.sendContext,
      notification: buildDigestPlainPayload({ digest, now: clock() }),
    };

    // The attempt row hangs off a notification that still exists (newest first).
    const notificationId = items
      .toReversed()
      .find((item) => item.notificationId)?.notificationId;
    const result = await dispatchWithAttempt({
      database,
      logger,
      strategy,
      notificationId: notificationId ?? undefined,
      hookSink: getDispatchHookSink(),
      send: () =>
        strategy.sendDigest
          ? strategy.sendDigest({
              user,
              contact,
              digest,
              strategyConfig,
              userConfig,
              layoutConfig,
              logger,
            })
          : strategy.send(sendContext),
    });
    return result.ok
      ? { outcome: "delivered" }
      : {
          outcome: "failed",
          error: result.error ?? "Delivery failed",
          failure: result.failure,
          retryAfterMs: result.retryAfterMs,
        };
  };

  /**
   * Parse each held row's jsonb payload. A row an older release wrote that no
   * longer matches the payload schema is logged and left out, never sent
   * malformed.
   */
  function readableHeldItems({
    items,
  }: {
    items: HeldItem[];
  }): Array<HeldItem & { notification: NotificationPayload }> {
    return items.flatMap((item) => {
      const parsed = HeldNotificationPayloadSchema.safeParse(item.payload);
      if (parsed.success) return [{ ...item, notification: parsed.data }];
      logger.warn(
        `[external-delivery] Skipping unreadable held notification ${item.id} (${item.strategyQualifiedId}): ${parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
          .join("; ")}`,
      );
      return [];
    });
  }

  function buildDigest({
    items: heldItems,
    now,
  }: {
    items: HeldItem[];
    now: Date;
  }): NotificationDigest {
    const items = readableHeldItems({ items: heldItems });
    // Show the most important, then the most recent, in time order.
    const ranked = items.toSorted(
      (a, b) =>
        IMPORTANCE_RANK[b.importance] - IMPORTANCE_RANK[a.importance] ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
    const shown = ranked
      .slice(0, DIGEST_MAX_ITEMS)
      .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const baseUrl = getBaseUrl();
    const oldest =
      items.length === 0
        ? now.getTime()
        : Math.min(...items.map((i) => i.createdAt.getTime()));
    return {
      reason: digestReason({ items }),
      items: shown.map((item) => item.notification),
      totalCount: items.length,
      importance: maxImportance({ items }),
      windowStart: new Date(oldest).toISOString(),
      windowEnd: now.toISOString(),
      ...(baseUrl
        ? {
            inboxUrl: `${baseUrl.replace(/\/$/, "")}${resolveRoute(notificationRoutes.routes.home)}`,
          }
        : {}),
    };
  }

  return {
    prepareFanOut,
    sendToUserChannels,
    retryDelivery,
    deliverDigest,
    buildDigest,
  };
}

export type ExternalDelivery = ReturnType<typeof createExternalDelivery>;
