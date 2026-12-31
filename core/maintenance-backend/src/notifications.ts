import {
  CatalogApi,
  catalogRoutes,
  createSystemSubject,
} from "@checkstack/catalog-common";
import type { AuthApi } from "@checkstack/auth-common";
import type { InferClient, Logger } from "@checkstack/common";
import { resolveRoute, unknownName } from "@checkstack/common";
import type {
  FollowSubject,
  NotificationApi,
  NotificationStage,
} from "@checkstack/notification-common";
import { buildUpdateMessageSuffix } from "@checkstack/notification-common";
import {
  maintenanceRoutes,
  maintenanceCollapseKey,
  maintenanceAlertType,
  maintenanceFollowSubject,
  maintenanceTarget,
  maintenanceResourceTypes,
} from "@checkstack/maintenance-common";
import {
  buildMaintenanceNotificationBody,
  maintenanceNotificationDetails,
} from "./notification-body";

/**
 * The `about` subjects of a maintenance notification: the maintenance itself,
 * with its affected systems as inline parents. The parents make followers of
 * those systems (and, via stored edges, of their groups) receive it, and drive
 * the read-access check (a maintenance is readable when one of its systems is).
 */
export function buildMaintenanceAbout({
  maintenanceId,
  systemIds,
}: {
  maintenanceId: string;
  systemIds: readonly string[];
}): FollowSubject[] {
  return [maintenanceFollowSubject({ maintenanceId, systemIds })];
}

/**
 * Send a single notification to everyone who follows the maintenance, one of
 * its affected systems, one of their groups, or everything. Coverage, mutes
 * and dedup are handled inside notification-backend.
 */
export async function notifyAffectedSystems(props: {
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<typeof NotificationApi>;
  authClient: Pick<InferClient<typeof AuthApi>, "listPrivateObjectIds">;
  logger: Logger;
  maintenanceId: string;
  maintenanceTitle: string;
  systemIds: string[];
  systemNames?: Map<string, string>;
  action: "created" | "updated" | "started" | "completed";
  /**
   * The maintenance's own description - what is planned. Included so a
   * follower learns the substance from the notification instead of having to
   * open the app. User-supplied markdown, sanitized before it reaches the body.
   */
  description?: string | null;
  /** Scheduled window start. Sent as data: each reader sees it in their own time zone. */
  startAt?: Date | string | null;
  /** Scheduled window end, sent as data like the start. */
  endAt?: Date | string | null;
  /**
   * The latest maintenance update's free-text message. When present it is
   * escaped, single-lined, truncated, and appended to the notification body as
   * a blockquote so followers see WHAT changed, not just that something did.
   * User-supplied, so it is always sanitized before it reaches a markdown body.
   */
  updateMessage?: string;
  /**
   * Who may read `updateMessage`; defaults to everyone. Readers without an
   * account never get the message of a `logged_in` update.
   */
  updateVisibility?: "public" | "logged_in";
}): Promise<void> {
  const {
    notificationClient,
    authClient,
    logger,
    maintenanceId,
    maintenanceTitle,
    systemIds,
    systemNames,
    action,
    description,
    startAt,
    endAt,
    updateMessage,
    updateVisibility = "public",
  } = props;
  void props.catalogClient;

  const uniqueSystemIds = [...new Set(systemIds)];
  if (uniqueSystemIds.length === 0) return;

  const actionText = {
    created: "scheduled",
    updated: "updated",
    started: "started",
    completed: "completed",
  }[action];

  const maintenanceDetailPath = resolveRoute(maintenanceRoutes.routes.detail, {
    maintenanceId,
  });
  const subjects = uniqueSystemIds.map((systemId) =>
    createSystemSubject({
      id: systemId,
      name: systemNames?.get(systemId) ?? unknownName({ thing: "system" }),
      url: resolveRoute(catalogRoutes.routes.systemDetail, { systemId }),
    }),
  );

  const bodyWith = (message: string | undefined) =>
    buildMaintenanceNotificationBody({
      maintenanceTitle,
      actionText,
      description,
      updateMessageSuffix: buildUpdateMessageSuffix({ message }),
    });

  // A note for signed-in readers is no news to anybody else, but the status it
  // came with is.
  const messageIsPublic = updateVisibility === "public";
  const externalBody =
    (messageIsPublic || action !== "updated") &&
    (await isPublicMaintenance({ authClient, logger, maintenanceId }))
      ? bodyWith(messageIsPublic ? updateMessage : undefined)
      : null;

  try {
    await notificationClient.notifyFollowers({
      alertTypeId: maintenanceAlertType.id,
      stage: maintenanceStage(action),
      about: buildMaintenanceAbout({
        maintenanceId,
        systemIds: uniqueSystemIds,
      }),
      title: `Maintenance ${actionText}: ${maintenanceTitle}`,
      body: bodyWith(updateMessage),
      externalBody,
      details: maintenanceNotificationDetails({ startAt, endAt }),
      importance: "info",
      action: { label: "View maintenance", url: maintenanceDetailPath },
      collapseKey: maintenanceCollapseKey(maintenanceId),
      // Chat channels keep one thread per maintenance: scheduling starts it,
      // updates reply in it, and completion closes it.
      thread: { event: maintenanceThreadEvent(action) },
      subjects,
    });
  } catch (error) {
    logger.warn(
      `Failed to notify followers for maintenance ${maintenanceId}:`,
      error,
    );
  }
}

/**
 * Whether people without an account may hear about this maintenance: not when a
 * team made it private. The public status page asks the same question before it
 * lists one. When the answer cannot be read, it is no.
 */
async function isPublicMaintenance({
  authClient,
  logger,
  maintenanceId,
}: {
  authClient: Pick<InferClient<typeof AuthApi>, "listPrivateObjectIds">;
  logger: Logger;
  maintenanceId: string;
}): Promise<boolean> {
  try {
    const privateIds = await authClient.listPrivateObjectIds({
      objectType: maintenanceResourceTypes.maintenance,
    });
    return !privateIds.includes(maintenanceId);
  } catch (error) {
    logger.warn(
      `Status page subscribers are not told about maintenance ${maintenanceId}: could not read whether it is private:`,
      error,
    );
    return false;
  }
}

/** Whether the message says the maintenance is over, for channels that leave that out. */
export function maintenanceStage(
  action: "created" | "updated" | "started" | "completed",
): NotificationStage {
  if (action === "completed") return "over";
  return action === "created" ? "opened" : "update";
}

/** Where a maintenance notification sits in its external-channel thread. */
export function maintenanceThreadEvent(
  action: "created" | "updated" | "started" | "completed",
): "start" | "update" | "resolve" {
  if (action === "created") return "start";
  if (action === "completed") return "resolve";
  return "update";
}

/**
 * Remove the follow resource of a deleted maintenance, so everyone's follows
 * and mutes of it go away. Best effort: the maintenance is already deleted, so
 * a failure is logged and never surfaces to the caller.
 */
export async function removeMaintenanceFollowResource({
  notificationClient,
  logger,
  maintenanceId,
}: {
  notificationClient: InferClient<typeof NotificationApi>;
  logger: Logger;
  maintenanceId: string;
}): Promise<void> {
  try {
    await notificationClient.removeNotificationResource({
      targetTypeId: maintenanceTarget.id,
      resourceKey: maintenanceId,
    });
  } catch (error) {
    logger.warn(
      `Failed to remove follows of deleted maintenance ${maintenanceId}:`,
      error,
    );
  }
}

/**
 * Register or refresh the follow resource of a maintenance, so follow lists
 * show its current title. Best effort, like removal.
 */
export async function upsertMaintenanceFollowResource({
  notificationClient,
  logger,
  maintenanceId,
  title,
}: {
  notificationClient: InferClient<typeof NotificationApi>;
  logger: Logger;
  maintenanceId: string;
  title: string;
}): Promise<void> {
  try {
    await notificationClient.upsertNotificationResource({
      targetTypeId: maintenanceTarget.id,
      resource: {
        resourceKey: maintenanceTarget.keyOf({ maintenanceId, title }),
        displayLabel: maintenanceTarget.labelOf({ maintenanceId, title }),
      },
    });
  } catch (error) {
    logger.warn(
      `Failed to register follow resource for maintenance ${maintenanceId}:`,
      error,
    );
  }
}
