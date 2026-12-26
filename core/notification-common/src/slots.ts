import { pluginMetadata } from "./plugin-metadata";
import type { ComponentType } from "react";
import type { Text } from "@checkstack/common";
import { createSlot, type SlotOrdering } from "@checkstack/frontend-api";
import type { AlertType, AnyNotificationTarget } from "./follows";

/**
 * Frontend rendering metadata for a notification subject `kind`. Domain
 * plugins declare their kinds as extensions of {@link SubjectKindSlot} so the
 * bell and notifications page can show kind-appropriate icons and labels.
 *
 * Kinds are namespaced as `<pluginId>.<localKind>` (matching the backend
 * convention enforced by `NotificationSubjectSchema`). Unknown kinds
 * (e.g., from a plugin the current user hasn't installed) fall back to a
 * generic chip.
 */
export interface SubjectKindRenderer {
  /** Human-readable singular label, e.g., "System". */
  label: Text;
  /** Icon component shown in the chip (any lucide icon fits). */
  icon: ComponentType<{ className?: string }>;
}

/** Metadata of a {@link SubjectKindSlot} extension. */
export interface SubjectKindMetadata extends SubjectKindRenderer, SlotOrdering {
  /** The qualified kind the extension renders, e.g. `catalog.system`. */
  kind: string;
}

/**
 * Notification subject kinds contributed by the plugins that emit them. A
 * metadata-only slot (nothing is rendered): the chips read `label` and `icon`.
 *
 * @example
 * import { Server } from "lucide-react";
 *
 * // In the plugin that emits `catalog.system` subjects
 * const ext = extensionScope({ plugin: pluginMetadata });
 * ext.metadata(SubjectKindSlot, {
 *   id: "subject-kind.system",
 *   metadata: { kind: `${pluginMetadata.pluginId}.system`, label: "System", icon: Server },
 * });
 */
export const SubjectKindSlot = createSlot<undefined, SubjectKindMetadata>({ plugin: pluginMetadata, id: "subject-kind" });

/** A panel in the Follow menu; receives the followed resource's key. */
export type FollowDetailsComponent = ComponentType<{ resourceKey: string }>;

/** Metadata of a {@link FollowDetailsSlot} extension. */
export interface FollowDetailsMetadata extends SlotOrdering {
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
 * });
 * ```
 */
export const FollowDetailsSlot = createSlot<undefined, FollowDetailsMetadata>({ plugin: pluginMetadata, id: "follow-details" });

/** Build the metadata of a {@link FollowDetailsSlot} contribution. */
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
    alertTypeId: alertType.id,
    targetTypeId: target.id,
    component,
  };
}
