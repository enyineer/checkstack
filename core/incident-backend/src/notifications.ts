import {
  CatalogApi,
  catalogRoutes,
  createSystemSubject,
} from "@checkstack/catalog-common";
import type { Logger } from "@checkstack/backend-api";
import type { InferClient } from "@checkstack/common";
import { resolveRoute } from "@checkstack/common";
import type {
  FollowSubject,
  NotificationApi,
} from "@checkstack/notification-common";
import { buildUpdateMessageSuffix } from "@checkstack/notification-common";
import { TRIAGE_ACKNOWLEDGE_ACTION_ID } from "@checkstack/triage-common";
import {
  incidentRoutes,
  incidentCollapseKey,
  incidentAlertType,
  incidentFollowSubject,
  incidentTarget,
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
}): Promise<void> {
  const {
    notificationClient,
    logger,
    incidentId,
    incidentTitle,
    systemIds,
    systemNames,
    action,
    severity,
    updateMessage,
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
      name: systemNames?.get(systemId) ?? systemId,
      url: resolveRoute(catalogRoutes.routes.systemDetail, { systemId }),
    }),
  );

  const messageSuffix = buildUpdateMessageSuffix({ message: updateMessage });

  try {
    await notificationClient.notifyFollowers({
      alertTypeId: incidentAlertType.alertTypeId,
      about: buildIncidentAbout({ incidentId, systemIds: uniqueSystemIds }),
      title: `Incident ${actionText}: ${incidentTitle}`,
      body: `Incident **"${incidentTitle}"** has been ${actionText}.${messageSuffix}`,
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
      targetTypeId: incidentTarget.targetTypeId,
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
      targetTypeId: incidentTarget.targetTypeId,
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
