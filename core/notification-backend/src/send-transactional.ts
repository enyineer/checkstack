import type {
  ErasedNotificationSendContext,
  NotificationPayload,
  NotificationStrategyRegistry,
  RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { extractErrorMessage, resolveText, type Logger } from "@checkstack/common";
import type { TransactionalDelivery } from "@checkstack/notification-common";
import type { ChannelIdentity } from "./interaction-stores";
import { decideDelivery } from "./delivery-schedule";
import {
  channelPrefsFor,
  scheduleForUser,
  type DigestStore,
  type ScheduleStore,
} from "./delivery-stores";
import {
  confirmedLinkCodeChannels,
  type ProvenPersonalContact,
} from "./link-code-channels";
import { resolveStrategyUserConfig } from "./resolve-user-config";
import type { StrategyService, UserPreferenceConfig } from "./strategy-service";

export interface TransactionalResult {
  strategyId: string;
  success: boolean;
  /** Waits for the person's quiet hours to end or for their digest. */
  held?: boolean;
  error?: string;
}

export interface SendTransactionalDeps {
  logger: Logger;
  strategyRegistry: Pick<NotificationStrategyRegistry, "getStrategies">;
  strategyService: Pick<
    StrategyService,
    "getStrategyMeta" | "getStrategyConfig" | "getLayoutConfig" | "getUserPreference"
  >;
  schedule: Pick<ScheduleStore, "loadForUsers">;
  digests: Pick<DigestStore, "insert">;
  getUser: (args: {
    userId: string;
  }) => Promise<{ id: string; email: string; name: string | null } | undefined>;
  contactOf: (args: {
    strategy: RegisteredNotificationStrategy;
    userId: string;
    userEmail: string | undefined;
    userPreference: UserPreferenceConfig | undefined;
  }) => Promise<string | undefined>;
  /** Chat identities and personal addresses the person proved to own. */
  listIdentities: (args: { userId: string }) => Promise<ChannelIdentity[]>;
  listPersonalContacts: (args: { userId: string }) => Promise<ProvenPersonalContact[]>;
  now?: () => Date;
}

/** A direct message to one person, without an inbox entry (`sendTransactional`). */
export function createSendTransactional(deps: SendTransactionalDeps) {
  const { logger, strategyService } = deps;
  const clock = deps.now ?? (() => new Date());

  return async function sendTransactional({
    userId,
    notification,
    delivery = "direct",
  }: {
    userId: string;
    notification: Pick<NotificationPayload, "title" | "body" | "action"> & {
      importance?: NotificationPayload["importance"];
    };
    delivery?: TransactionalDelivery;
  }): Promise<{ deliveredCount: number; results: TransactionalResult[] }> {
    const user = await deps.getUser({ userId });
    if (!user) {
      return {
        deliveredCount: 0,
        results: [{ strategyId: "none", success: false, error: "User not found" }],
      };
    }
    const proven =
      delivery === "account"
        ? {
            identities: await deps.listIdentities({ userId }),
            personalContacts: await deps.listPersonalContacts({ userId }),
          }
        : undefined;
    const schedule =
      delivery === "scheduled"
        ? scheduleForUser({
            schedules: await deps.schedule.loadForUsers({ userIds: [userId] }),
            userId,
          })
        : undefined;
    const payload: NotificationPayload = {
      title: notification.title,
      body: notification.body,
      importance: notification.importance ?? "info",
      action: notification.action,
      timestamp: clock().toISOString(),
      type: "transactional",
    };

    const sendVia = async (
      strategy: RegisteredNotificationStrategy,
    ): Promise<TransactionalResult | undefined> => {
      const strategyId = strategy.qualifiedId;
      const failed = (error: string): TransactionalResult => ({
        strategyId,
        success: false,
        error,
      });
      const meta = await strategyService.getStrategyMeta(strategyId);
      if (!meta.enabled) return undefined;
      const pref = await strategyService.getUserPreference(userId, strategyId);
      // Account mail (a password reset) has to arrive somewhere: only the
      // account's own email address ignores the person's switch.
      const mandatory =
        delivery === "account" && strategy.contactResolution.type === "auth-email";
      if (pref?.enabled === false && !mandatory) {
        return failed("Switched off by this person");
      }
      const contact = proven
        ? confirmedLinkCodeChannels({
            strategies: [
              {
                qualifiedId: strategyId,
                displayName: resolveText(strategy.label),
                contactResolution: strategy.contactResolution,
              },
            ],
            enabledStrategyIds: new Set([strategyId]),
            preferences: new Map(pref ? [[strategyId, pref]] : []),
            ...proven,
            verifiedEmail: user.email,
          })[0]?.contact
        : await deps.contactOf({
            strategy,
            userId,
            userEmail: user.email,
            userPreference: pref,
          });
      if (!contact) {
        return failed(
          proven
            ? "This person has not confirmed the channel as theirs"
            : "Could not resolve user contact for this channel",
        );
      }
      const strategyConfig = await strategyService.getStrategyConfig({ strategy });
      if (!strategyConfig) return failed("Strategy not configured");

      if (schedule) {
        const decision = decideDelivery({
          now: clock(),
          importance: payload.importance,
          urgency: "normal",
          quiet: schedule.quiet,
          channel: channelPrefsFor({ schedule, strategyQualifiedId: strategyId }),
        });
        if (decision.kind === "hold") {
          await deps.digests.insert({
            item: {
              userId,
              strategyQualifiedId: strategyId,
              notificationId: null,
              payload: { ...payload },
              importance: payload.importance,
              heldBy: decision.heldBy,
              releaseAt: decision.releaseAt,
            },
          });
          return { strategyId, success: true, held: true };
        }
      }

      // Erased context: the registered strategy's `send` parses every config
      // through the strategy's own schema before its typed `send` runs.
      const sendContext: ErasedNotificationSendContext = {
        user: {
          userId: user.id,
          email: user.email,
          displayName: user.name ?? undefined,
        },
        contact,
        notification: payload,
        strategyConfig,
        userConfig: await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: pref?.userConfig,
        }),
        layoutConfig: await strategyService.getLayoutConfig({ strategy }),
        logger,
      };
      const result = await strategy.send(sendContext);
      return { strategyId, success: result.ok, error: result.error };
    };

    // One channel, whatever is wrong with it, never stops the others.
    const outcomes = await Promise.all(
      deps.strategyRegistry.getStrategies().map(async (strategy) => {
        try {
          return await sendVia(strategy);
        } catch (error) {
          logger.warn(
            `[send-transactional] ${strategy.qualifiedId} failed: ${extractErrorMessage(error)}`,
          );
          return {
            strategyId: strategy.qualifiedId,
            success: false,
            error: extractErrorMessage(error, "Unknown error"),
          };
        }
      }),
    );
    const results = outcomes.filter((outcome) => outcome !== undefined);
    return {
      deliveredCount: results.filter((result) => result.success).length,
      results,
    };
  };
}
