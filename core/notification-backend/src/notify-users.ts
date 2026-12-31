import { type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText, unknownName } from "@checkstack/common";
import {
  IN_APP_DELIVERY_ID,
  NO_CHANNEL_DELIVERY_ID,
  qualifyNotificationUrls,
  type NotificationDetails,
  type NotificationStage,
} from "@checkstack/notification-common";
import type { FanOutAcknowledge } from "./external-delivery";
import type { FanOutOutcome, UserFanOutSender } from "./fan-out";
import type { FanOutStore, UserFanOut, UserFanOutRow } from "./fan-out-store";
import * as schema from "./schema";

export type NotifyUsersImportance = "info" | "warning" | "critical";

export interface NotifyUsersInput {
  userIds: string[];
  title: string;
  body: string;
  details?: NotificationDetails;
  importance?: NotifyUsersImportance;
  urgency: "normal" | "page";
  onCall?: boolean;
  stage?: NotificationStage;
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
  references?: Array<{ kind: string; id: string }>;
  timeZone?: string;
}

export interface NotifyUsersDelivery {
  strategyQualifiedId: string;
  strategyLabel: string;
  success: boolean;
  error?: string;
  /** The outcome is not known yet. */
  pending?: boolean;
}

export interface NotifyUsersResult {
  notified: Array<{
    userId: string;
    notificationId: string;
    deliveries: NotifyUsersDelivery[];
  }>;
}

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
  store: Pick<FanOutStore, "insertNotifications" | "existing" | "claimFor">;
  fanOut: UserFanOutSender;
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
  now?: () => Date;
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
 *
 * A call repeated with the same idempotency key sends nothing twice. It
 * finishes what an interrupted earlier call left open and returns the stored
 * notifications again, so the caller always learns who was notified.
 */
export function createNotifyUsers(deps: NotifyUsersDeps) {
  const { database, logger, strategyRegistry, store } = deps;
  const labelOf = (qualifiedId: string): string =>
    resolveText(
      strategyRegistry.getStrategy({ qualifiedId })?.label ?? unknownName({ thing: "channel" }),
    );
  const clock = deps.now ?? (() => new Date());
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

    const { action, subjects } = qualifyNotificationUrls({
      baseUrl: deps.baseUrl?.() ?? process.env.BASE_URL,
      action: input.action,
      subjects: input.subjects,
    });
    const claim = { token: randomUUID(), now: clock() };
    const payload: UserFanOut = {
      message: {
        title: input.title,
        body: input.body,
        importance,
        urgency: input.urgency,
        onCall: input.onCall,
        stage: input.stage,
        type: "notification",
        action,
        subjects,
        fields: input.fields,
        callFlowId: input.callFlowId,
        teamId: input.teamId,
        references: input.references,
        timeZone: input.timeZone,
        timestamp: claim.now.toISOString(),
      },
      details: input.details,
      acknowledge: input.acknowledge,
    };
    const inserted = await store.insertNotifications({
      notifications: known.map((userId) => ({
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
      payload,
      claim,
    });
    const insertedIds = new Set(inserted.map((row) => row.notificationId));
    const stored =
      inserted.length < known.length
        ? await store.existing({
            idempotencyKey: input.idempotencyKey,
            userIds: known,
          })
        : [];
    const earlier = stored.filter((row) => !insertedIds.has(row.notificationId));
    const resumed = await store.claimFor({
      notificationIds: earlier
        .filter((row) => row.outstanding)
        .map((row) => row.notificationId),
      claim,
    });
    const rows: UserFanOutRow[] = [...inserted, ...resumed];

    await Promise.all(
      rows.map(async (row) => {
        try {
          await deps.onInApp({
            userId: row.userId,
            notificationId: row.notificationId,
            title: input.title,
            body: input.body,
            importance,
          });
        } catch (error) {
          // The notification is stored; only the live update is missing.
          logger.warn(
            `[notify-users] Could not refresh the inbox of ${row.userId}: ${extractErrorMessage(error)}`,
          );
        }
      }),
    );

    const send = async (): Promise<Map<string, FanOutOutcome>> => {
      if (rows.length === 0) return new Map();
      const { done } = await deps.fanOut.start({
        rows,
        token: claim.token,
        fanOut: payload,
      });
      return done;
    };
    const notified = [...inserted, ...earlier];
    if (!isPage) {
      void send().catch((error: unknown) => {
        logger.error(
          `[notify-users] Fan-out failed, trying again: ${extractErrorMessage(error)}`,
        );
      });
      return {
        notified: notified.map((row) => ({
          userId: row.userId,
          notificationId: row.notificationId,
          deliveries: [],
        })),
      };
    }

    const outcomes = await send();
    const attempts = await database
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
          notified.map((row) => row.notificationId),
        ),
      );
    const claimedIds = new Set(rows.map((row) => row.notificationId));
    /** Sends another pod is still working on. */
    const elsewhere = new Set(
      earlier
        .filter((row) => row.outstanding && !claimedIds.has(row.notificationId))
        .map((row) => row.notificationId),
    );
    return {
      notified: notified.map(({ userId, notificationId }) => {
        const outcome = outcomes.get(notificationId);
        const recorded = new Set(
          attempts
            .filter((attempt) => attempt.notificationId === notificationId)
            .map((attempt) => attempt.strategyQualifiedId),
        );
        const outside: NotifyUsersDelivery[] = [
          ...attempts
            .filter((attempt) => attempt.notificationId === notificationId)
            .map((attempt) => ({
              strategyQualifiedId: attempt.strategyQualifiedId,
              strategyLabel: labelOf(attempt.strategyQualifiedId),
              success: attempt.status === "success",
              ...(attempt.status === "failure" && attempt.errorMessage ? { error: attempt.errorMessage } : {}),
            })),
          // Took the message and reports later how it went (a phone call).
          ...(outcome?.sent ?? [])
            .filter((id) => !recorded.has(id))
            .map((id) => ({
              strategyQualifiedId: id,
              strategyLabel: labelOf(id),
              success: true,
              pending: true,
            })),
          ...(outcome?.open ?? []).map((channel) => ({
            strategyQualifiedId: channel.strategyQualifiedId,
            strategyLabel: labelOf(channel.strategyQualifiedId),
            success: false,
            error: `Not sent yet, Checkstack tries again: ${channel.error}`.slice(0, 2000),
            pending: true,
          })),
        ];
        if (outside.length === 0) {
          const pending = outcome?.unfinished === true || elsewhere.has(notificationId);
          outside.push({
            strategyQualifiedId: NO_CHANNEL_DELIVERY_ID,
            strategyLabel: "Outside the app",
            success: false,
            ...(pending ? { pending } : {}),
            error: pending
              ? "Not sent yet, Checkstack tries again"
              : "No notification channel outside the app reaches this person",
          });
        }
        return {
          userId,
          notificationId,
          deliveries: [
            {
              strategyQualifiedId: IN_APP_DELIVERY_ID,
              strategyLabel: "In app",
              success: true,
            },
            ...outside,
          ],
        };
      }),
    };
  };
}
