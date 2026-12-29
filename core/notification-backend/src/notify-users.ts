import { type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import {
  qualifyNotificationUrls,
  type NotificationDetails,
} from "@checkstack/notification-common";
import type { FanOutAcknowledge } from "./external-delivery";
import type {
  ExternalDelivery,
  PreparedStrategyConfig,
} from "./external-delivery";
import * as schema from "./schema";

export type NotifyUsersImportance = "info" | "warning" | "critical";

export interface NotifyUsersInput {
  userIds: string[];
  title: string;
  body: string;
  details?: NotificationDetails;
  importance?: NotifyUsersImportance;
  urgency: "normal" | "page";
  action?: { label: string; url: string };
  subjects: NonNullable<
    Parameters<typeof qualifyNotificationUrls>[0]["subjects"]
  >;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  collapseKey?: string;
  idempotencyKey: string;
  /** Ids the caller chose, by user id; the others are generated. */
  notificationIds?: Record<string, string>;
  acknowledge?: FanOutAcknowledge;
  callFlowId?: string;
  teamId?: string;
}

export interface NotifyUsersDelivery {
  strategyQualifiedId: string;
  strategyLabel: string;
  success: boolean;
  error?: string;
}

export interface NotifyUsersResult {
  notified: Array<{
    userId: string;
    notificationId: string;
    deliveries: NotifyUsersDelivery[];
  }>;
}

/** The in-app notification is reported as a delivery with this id. */
export const IN_APP_DELIVERY_ID = "in-app";

/** A page is always critical, whatever the caller asked for. */
export function importanceOf({
  urgency,
  importance,
}: {
  urgency: "normal" | "page";
  importance?: NotifyUsersImportance;
}): NotifyUsersImportance {
  if (urgency === "page") return "critical";
  return importance ?? "info";
}

export interface NotifyUsersDeps {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  strategyRegistry: NotificationStrategyRegistry;
  delivery: Pick<ExternalDelivery, "prepareFanOut" | "sendToUserChannels">;
  preloadStrategyConfigs: (
    strategies: ReturnType<NotificationStrategyRegistry["getStrategies"]>,
  ) => Promise<Map<string, PreparedStrategyConfig>>;
  /** True for a user that exists (unknown ids are skipped). */
  userExists: (args: { userId: string }) => Promise<boolean>;
  onInApp: (args: {
    userId: string;
    notificationId: string;
    title: string;
    body: string;
    importance: NotifyUsersImportance;
  }) => Promise<void> | void;
  baseUrl?: () => string | undefined;
}

/**
 * Notify an explicit list of users (the engine behind `notifyUsers`). The
 * caller is a trusted service that already chose the recipients, so follows,
 * mutes and read access are not consulted.
 *
 * A page (`urgency: "page"`) is awaited: every recipient's fan-out finishes
 * before this returns, and the per-channel outcome is read back from the
 * delivery-attempt rows. A page is never written to the digest store; the
 * delivery schedule is bypassed inside `sendToUserChannels`.
 */
export function createNotifyUsers(deps: NotifyUsersDeps) {
  const { database, logger, strategyRegistry, delivery } = deps;
  return async function notifyUsers(
    input: NotifyUsersInput,
  ): Promise<NotifyUsersResult> {
    const importance = importanceOf(input);
    const isPage = input.urgency === "page";
    const uniqueIds = [...new Set(input.userIds)];
    const checked = await Promise.all(
      uniqueIds.map(async (userId) =>
        (await deps.userExists({ userId })) ? userId : undefined,
      ),
    );
    const known = checked.filter((id): id is string => id !== undefined);
    if (known.length === 0) return { notified: [] };

    const inserted = await database
      .insert(schema.notifications)
      .values(
        known.map((userId) => ({
          id: input.notificationIds?.[userId],
          userId,
          title: input.title,
          body: input.body,
          action: input.action,
          importance,
          collapseKey: input.collapseKey,
          subjects: input.subjects,
          details: input.details,
          idempotencyKey: input.idempotencyKey,
        })),
      )
      .onConflictDoNothing()
      .returning({
        id: schema.notifications.id,
        userId: schema.notifications.userId,
      });
    if (inserted.length === 0) return { notified: [] };

    await Promise.all(
      inserted.map((n) =>
        deps.onInApp({
          userId: n.userId,
          notificationId: n.id,
          title: input.title,
          body: input.body,
          importance,
        }),
      ),
    );

    const notificationIdByUser = new Map(inserted.map((n) => [n.userId, n.id]));
    const preparedConfigs = await deps.preloadStrategyConfigs(
      strategyRegistry.getStrategies(),
    );
    const deliveredAt = new Date();
    const fanOutAll = async () => {
      if (preparedConfigs.size === 0) return;
      const { action: qualifiedAction, subjects: qualifiedSubjects } =
        qualifyNotificationUrls({
          baseUrl: deps.baseUrl?.() ?? process.env.BASE_URL,
          action: input.action,
          subjects: input.subjects,
        });
      const fanOut = await delivery.prepareFanOut({
        recipients: inserted.map((n) => n.userId),
        notificationIds: notificationIdByUser,
        preparedConfigs,
        acknowledge: input.acknowledge,
      });
      const sends = inserted.map((n) =>
        delivery
          .sendToUserChannels({
            userId: n.userId,
            notificationId: n.id,
            notification: {
              title: input.title,
              body: input.body,
              details: input.details,
              importance,
              urgency: input.urgency,
              ...(input.callFlowId ? { callFlowId: input.callFlowId } : {}),
              ...(input.teamId ? { teamId: input.teamId } : {}),
            },
            preparedConfigs,
            qualifiedAction,
            qualifiedSubjects,
            rich: {
              fields: input.fields,
              timestamp: deliveredAt.toISOString(),
            },
            fanOut,
          })
          .catch((error: unknown) => {
            logger.error(
              `[notify-users] Fan-out for user ${n.userId} failed: ${extractErrorMessage(error)}`,
            );
          }),
      );
      if (isPage) await Promise.allSettled(sends);
    };
    if (isPage) await fanOutAll();
    else
      void fanOutAll().catch((error: unknown) => {
        logger.error(
          `[notify-users] Fan-out failed: ${extractErrorMessage(error)}`,
        );
      });

    const attempts = isPage
      ? await database
          .select({
            notificationId: schema.notificationDeliveryAttempts.notificationId,
            strategyQualifiedId:
              schema.notificationDeliveryAttempts.strategyQualifiedId,
            status: schema.notificationDeliveryAttempts.status,
            errorMessage: schema.notificationDeliveryAttempts.errorMessage,
          })
          .from(schema.notificationDeliveryAttempts)
          .where(
            inArray(
              schema.notificationDeliveryAttempts.notificationId,
              inserted.map((n) => n.id),
            ),
          )
      : [];

    return {
      notified: inserted.map((n) => ({
        userId: n.userId,
        notificationId: n.id,
        deliveries: isPage
          ? [
              {
                strategyQualifiedId: IN_APP_DELIVERY_ID,
                strategyLabel: "In app",
                success: true,
              },
              ...attempts
                .filter((a) => a.notificationId === n.id)
                .map((a): NotifyUsersDelivery => ({
                  strategyQualifiedId: a.strategyQualifiedId,
                  strategyLabel: resolveText(
                    strategyRegistry.getStrategy({
                      qualifiedId: a.strategyQualifiedId,
                    })?.label ?? a.strategyQualifiedId,
                  ),
                  success: a.status === "success",
                  ...(a.status === "failure" && a.errorMessage ? { error: a.errorMessage } : {}),
                })),
            ]
          : [],
      })),
    };
  };
}
