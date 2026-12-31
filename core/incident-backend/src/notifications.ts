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
import { TRIAGE_ACKNOWLEDGE_ACTION_ID } from "@checkstack/triage-common";
import {
  incidentRoutes,
  incidentCollapseKey,
  incidentAlertType,
  incidentFollowSubject,
  incidentTarget,
  incidentResourceTypes,
} from "@checkstack/incident-common";

/**
 * The `about` subjects of an incident notification: the incident itself, with
 * its affected systems as inline parents. The parents make followers of those
 * systems (and, via stored edges, of their groups) receive it, and drive the
 * read-access check (an incident is readable when one of its systems is).
 */
export function buildIncidentAbout({
  incidentId,
  systemIds,
}: {
  incidentId: string;
  systemIds: readonly string[];
}): FollowSubject[] {
  return [incidentFollowSubject({ incidentId, systemIds })];
}

/**
 * Send a single notification to everyone who follows the incident, one of its
 * affected systems, one of their groups, or everything. Coverage, mutes and
 * dedup are handled inside notification-backend; incident only supplies the
 * subject (incident + affected systems as parents) and the payload.
 */
export async function notifyAffectedSystems(props: {
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<typeof NotificationApi>;
  authClient: Pick<InferClient<typeof AuthApi>, "listPrivateObjectIds">;
  logger: Logger;
  incidentId: string;
  incidentTitle: string;
  systemIds: string[];
  systemNames?: Map<string, string>;
  action: "created" | "updated" | "resolved" | "reopened";
  severity: string;
  /**
   * The latest incident update's free-text message. When present it is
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
    incidentId,
    incidentTitle,
    systemIds,
    systemNames,
    action,
    severity,
    updateMessage,
    updateVisibility = "public",
  } = props;
  void props.catalogClient;

  const uniqueSystemIds = [...new Set(systemIds)];
  if (uniqueSystemIds.length === 0) return;

  const actionText = {
    created: "reported",
    updated: "updated",
    resolved: "resolved",
    reopened: "reopened",
  }[action];

  const importance = getImportance(action, severity);
  const incidentDetailPath = resolveRoute(incidentRoutes.routes.detail, {
    incidentId,
  });
  const subjects = uniqueSystemIds.map((systemId) =>
    createSystemSubject({
      id: systemId,
      name: systemNames?.get(systemId) ?? unknownName({ thing: "system" }),
      url: resolveRoute(catalogRoutes.routes.systemDetail, { systemId }),
    }),
  );

  const bodyWith = (message: string | undefined) =>
    `Incident **"${incidentTitle}"** has been ${actionText}.${buildUpdateMessageSuffix({ message })}`;

  // A note for signed-in readers is no news to anybody else, but the status it
  // came with is.
  const messageIsPublic = updateVisibility === "public";
  const externalBody =
    (messageIsPublic || action !== "updated") &&
    (await isPublicIncident({ authClient, logger, incidentId }))
      ? bodyWith(messageIsPublic ? updateMessage : undefined)
      : null;

  try {
    await notificationClient.notifyFollowers({
      alertTypeId: incidentAlertType.id,
      stage: incidentStage(action),
      about: buildIncidentAbout({ incidentId, systemIds: uniqueSystemIds }),
      title: `Incident ${actionText}: ${incidentTitle}`,
      body: bodyWith(updateMessage),
      externalBody,
      importance,
      action: { label: "View incident", url: incidentDetailPath },
      collapseKey: incidentCollapseKey(incidentId),
      subjects,
      // Chat channels keep one thread per incident: the first message starts
      // it, updates reply in it, and the resolution closes it.
      thread: { event: incidentThreadEvent(action) },
      // An Acknowledge button on chat messages (not on the closing message):
      // a click acknowledges the affected systems as the linked user.
      acknowledge:
        action === "resolved"
          ? undefined
          : {
              actionId: TRIAGE_ACKNOWLEDGE_ACTION_ID,
              params: { systemIds: uniqueSystemIds.slice(0, 50) },
            },
    });
  } catch (error) {
    logger.warn(
      `Failed to notify followers for incident ${incidentId}:`,
      error,
    );
  }
}

/**
 * Whether people without an account may hear about this incident: not when a
 * team made it private. The public status page asks the same question before it
 * lists one. When the answer cannot be read, it is no.
 */
async function isPublicIncident({
  authClient,
  logger,
  incidentId,
}: {
  authClient: Pick<InferClient<typeof AuthApi>, "listPrivateObjectIds">;
  logger: Logger;
  incidentId: string;
}): Promise<boolean> {
  try {
    const privateIds = await authClient.listPrivateObjectIds({
      objectType: incidentResourceTypes.incident,
    });
    return !privateIds.includes(incidentId);
  } catch (error) {
    logger.warn(
      `Status page subscribers are not told about incident ${incidentId}: could not read whether it is private:`,
      error,
    );
    return false;
  }
}

/**
 * Whether the message says the incident is over, for channels that leave that
 * out. A reopened incident began again.
 */
export function incidentStage(
  action: "created" | "updated" | "resolved" | "reopened",
): NotificationStage {
  if (action === "resolved") return "over";
  return action === "updated" ? "update" : "opened";
}

/** Where an incident notification sits in its external-channel thread. */
export function incidentThreadEvent(
  action: "created" | "updated" | "resolved" | "reopened",
): "start" | "update" | "resolve" {
  if (action === "created") return "start";
  if (action === "resolved") return "resolve";
  return "update";
}

function getImportance(
  action: "created" | "updated" | "resolved" | "reopened",
  severity: string,
): "info" | "warning" | "critical" {
  if (action === "resolved") return "info";
  if (severity === "critical") return "critical";
  if (severity === "major") return "warning";
  return "info";
}

/**
 * Remove the follow resource of a deleted incident, so everyone's follows and
 * mutes of it go away. Best effort: the incident is already deleted, so a
 * failure is logged and never surfaces to the caller.
 */
export async function removeIncidentFollowResource({
  notificationClient,
  logger,
  incidentId,
}: {
  notificationClient: InferClient<typeof NotificationApi>;
  logger: Logger;
  incidentId: string;
}): Promise<void> {
  try {
    await notificationClient.removeNotificationResource({
      targetTypeId: incidentTarget.id,
      resourceKey: incidentId,
    });
  } catch (error) {
    logger.warn(
      `Failed to remove follows of deleted incident ${incidentId}:`,
      error,
    );
  }
}

/**
 * Register or refresh the follow resource of an incident, so follow lists
 * show its current title. Best effort, like removal.
 */
export async function upsertIncidentFollowResource({
  notificationClient,
  logger,
  incidentId,
  title,
}: {
  notificationClient: InferClient<typeof NotificationApi>;
  logger: Logger;
  incidentId: string;
  title: string;
}): Promise<void> {
  try {
    await notificationClient.upsertNotificationResource({
      targetTypeId: incidentTarget.id,
      resource: {
        resourceKey: incidentTarget.keyOf({ incidentId, title }),
        displayLabel: incidentTarget.labelOf({ incidentId, title }),
      },
    });
  } catch (error) {
    logger.warn(
      `Failed to register follow resource for incident ${incidentId}:`,
      error,
    );
  }
}
