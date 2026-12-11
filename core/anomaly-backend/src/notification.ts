import type { Logger, SafeDatabase } from "@checkstack/backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import {
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
} from "@checkstack/catalog-common";
import type { InferClient } from "@checkstack/common";
import { resolveRoute } from "@checkstack/common";
import {
  anomalyCollapseKey,
  anomalyAlertType,
} from "@checkstack/anomaly-common";
import type { NotificationApi } from "@checkstack/notification-common";
import { AnomalyService } from "./service";
import * as schema from "./schema";

export type AnomalyNotificationAction =
  | "confirmed"
  | "recovered"
  | "drift_confirmed"
  | "drift_recovered";

export interface DispatchAnomalyNotificationInput {
  action: AnomalyNotificationAction;
  systemId: string;
  /**
   * Environment the anomaly belongs to. null = the env-less slice. When
   * non-null it is appended to the collapse key so two failing environments of
   * the same (system, field) render as two independent notification cards
   * instead of collapsing into one - mirroring healthcheck's per-env
   * `systemHealthCollapseKey(systemId, envId)`. Mutes stay env-agnostic
   * (per-system / per-field), which is the existing intended UX.
   */
  environmentId?: string | null;
  fieldPath: string;
  observedValue: string | boolean | number;
  baselineMean: number;
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<typeof NotificationApi>;
  db: SafeDatabase<typeof schema>;
  logger: Logger;
  /** Drift-specific: projected change over the baseline window. */
  projectedChange?: number;
}

/**
 * Dispatches anomaly notifications to the followers of the system.
 * Notification-backend walks the follow graph (system -> its catalog groups
 * -> everything) and applies follows, mutes and importance floors. Anomaly
 * only contributes the recipient-exclusion list (per-field / per-system
 * anomaly mutes) before delivery.
 */
export async function dispatchAnomalyNotification({
  action,
  systemId,
  environmentId,
  fieldPath,
  observedValue,
  baselineMean,
  catalogClient,
  notificationClient,
  db,
  logger,
  projectedChange,
}: DispatchAnomalyNotificationInput): Promise<void> {
  try {
    const system = await catalogClient.getSystem({ systemId });
    const systemName = system?.name ?? systemId;
    const actionUrl = resolveRoute(catalogRoutes.routes.systemDetail, {
      systemId,
    });

    const obsStr =
      typeof observedValue === "number"
        ? observedValue.toFixed(2)
        : String(observedValue);
    const baseStr = baselineMean.toFixed(2);
    const driftStr =
      projectedChange === undefined
        ? ""
        : `${projectedChange >= 0 ? "+" : ""}${projectedChange.toFixed(2)}`;

    const { title, message } = buildNotificationCopy({
      action,
      systemName,
      fieldPath,
      obsStr,
      baseStr,
      driftStr,
    });

    const importance = getImportance(action);

    // Mute exclusions are computed against the candidate set the
    // dispatcher will produce — for that we need to know who *would*
    // be reached. Ask the AnomalyService for everyone muted on this
    // (system, fieldPath) regardless of follow state; backend
    // does the intersection during dispatch (followers minus excluded).
    const service = new AnomalyService(db);
    const mutedUserIds = await service.getMutedUserIds({
      systemId,
      fieldPath,
    });

    await notificationClient.notifyFollowers({
      alertTypeId: anomalyAlertType.alertTypeId,
      about: [anomalyAlertType.about(catalogSystemTarget, systemId)],
      excludeUserIds: [...mutedUserIds],
      title,
      body: message,
      importance,
      action: { label: "View system", url: actionUrl },
      // Env-qualify the collapse key so two failing environments of the same
      // (system, field) stay independent cards. The env-less slice keeps the
      // pre-feature two-segment key so its notifications are unchanged.
      collapseKey:
        environmentId == null
          ? anomalyCollapseKey(systemId, fieldPath)
          : anomalyCollapseKey(systemId, fieldPath, environmentId),
      subjects: [
        createSystemSubject({
          id: systemId,
          name: systemName,
          url: actionUrl,
        }),
      ],
    });
  } catch (error) {
    logger.warn(
      `Failed to dispatch anomaly ${action} notification for ${systemId}`,
      error,
    );
  }
}

function buildNotificationCopy({
  action,
  systemName,
  fieldPath,
  obsStr,
  baseStr,
  driftStr,
}: {
  action: AnomalyNotificationAction;
  systemName: string;
  fieldPath: string;
  obsStr: string;
  baseStr: string;
  driftStr: string;
}): { title: string; message: string } {
  switch (action) {
    case "confirmed": {
      return {
        title: `Anomaly Detected: ${systemName}`,
        message: `Anomaly confirmed for **${fieldPath}**. Observed: ${obsStr}, Baseline: ${baseStr}.`,
      };
    }
    case "recovered": {
      return {
        title: `Anomaly Recovered: ${systemName}`,
        message: `Anomaly recovered for **${fieldPath}**. Observed: ${obsStr}, Baseline: ${baseStr}.`,
      };
    }
    case "drift_confirmed": {
      const projectionFragment =
        driftStr === ""
          ? ""
          : ` Projected change over the baseline window: ${driftStr}.`;
      return {
        title: `Trend Drift Detected: ${systemName}`,
        message: `**${fieldPath}** is drifting. Current mean: ${obsStr}, Baseline: ${baseStr}.${projectionFragment}`,
      };
    }
    case "drift_recovered": {
      return {
        title: `Trend Drift Recovered: ${systemName}`,
        message: `**${fieldPath}** has stabilized. Current mean: ${obsStr}, Baseline: ${baseStr}.`,
      };
    }
  }
}

export function getImportance(
  action: AnomalyNotificationAction,
): "info" | "warning" {
  if (action === "recovered" || action === "drift_recovered") return "info";
  return "warning";
}
