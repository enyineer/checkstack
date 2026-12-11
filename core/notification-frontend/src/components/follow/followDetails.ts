import { useMemo, type ComponentType } from "react";
import type { AlertType, AnyNotificationTarget } from "@checkstack/notification-common";
import { createSlot, useSlotExtensions } from "@checkstack/frontend-api";

/** A panel in the Follow menu; receives the followed resource's key. */
export type FollowDetailsComponent = ComponentType<{ resourceKey: string }>;

export interface FollowDetailsMetadata {
  alertTypeId: string;
  targetTypeId: string;
  component: FollowDetailsComponent;
}

/**
 * Extra controls for one alert type inside the Follow menu of one target type
 * (anomaly's per-metric mute list on a system). Contribute with
 * {@link followDetails}:
 *
 * ```ts
 * ext.metadata(FollowDetailsSlot, {
 *   id: "follow-details.anomaly-system",
 *   metadata: followDetails({
 *     alertType: anomalyAlertType,
 *     target: catalogSystemTarget,
 *     component: AnomalyFieldMuteList,
 *   }),
 * }),
 * ```
 */
export const FollowDetailsSlot = createSlot<undefined, FollowDetailsMetadata>(
  "notification.follow-details",
);

export function followDetails({
  alertType,
  target,
  component,
}: {
  alertType: AlertType;
  target: AnyNotificationTarget;
  component: FollowDetailsComponent;
}): FollowDetailsMetadata {
  return {
    alertTypeId: alertType.alertTypeId,
    targetTypeId: target.targetTypeId,
    component,
  };
}

/** The detail panels contributed for a target type, by alert type id. */
export function useFollowDetails(targetTypeId: string): ReadonlyMap<string, FollowDetailsComponent> {
  const extensions = useSlotExtensions(FollowDetailsSlot);
  return useMemo(
    () =>
      new Map(
        extensions
          .map((e) => e.metadata)
          .filter((m) => m.targetTypeId === targetTypeId)
          .map((m) => [m.alertTypeId, m.component]),
      ),
    [extensions, targetTypeId],
  );
}
