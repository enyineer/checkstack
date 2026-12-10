import { useMemo, type ComponentType } from "react";
import type { NotificationSubscriptionSpec } from "@checkstack/notification-common";
import { createSlot, useSlotExtensions } from "@checkstack/frontend-api";

/**
 * Optional per-spec sub-control panel - anomaly's per-field mute list, future
 * severity / channel filters, etc. The dialog renders rows from the backend's
 * spec registry (single source of truth); plugins that want sub-granularity
 * contribute their React component to {@link SubscriptionSubControlsSlot}
 * keyed by `specId`.
 */
export type SubscriptionSubControlsComponent<TResource = unknown> =
  ComponentType<{
    resource: TResource;
    groupId: string;
  }>;

/** Metadata of a {@link SubscriptionSubControlsSlot} extension. */
export interface SubscriptionSubControlsMetadata {
  /** The subscription spec the panel belongs to. */
  specId: string;
  /** The panel, rendered inside the spec's row when the user expands it. */
  component: SubscriptionSubControlsComponent<unknown>;
}

/**
 * Sub-control panels for subscription rows. A metadata-only slot: the row looks
 * the panel up by spec id and renders it. Build the metadata with
 * {@link subscriptionSubControls} so the panel is checked against the spec's
 * resource type.
 */
export const SubscriptionSubControlsSlot = createSlot<
  undefined,
  SubscriptionSubControlsMetadata
>("notification.subscription-sub-controls");

/**
 * The metadata of a sub-control panel for `spec`. The component's `resource`
 * prop is typed from the spec, so a mismatch fails to compile.
 *
 * @example
 * ext.metadata(SubscriptionSubControlsSlot, {
 *   id: "subscription-sub-controls.system",
 *   metadata: subscriptionSubControls({
 *     spec: anomalySystemSubscription,
 *     component: AnomalyFieldMuteList,
 *   }),
 * });
 */
export function subscriptionSubControls<TResource>({
  spec,
  component,
}: {
  spec: NotificationSubscriptionSpec<TResource>;
  component: SubscriptionSubControlsComponent<TResource>;
}): SubscriptionSubControlsMetadata {
  return {
    specId: spec.specId,
    component: component as SubscriptionSubControlsComponent<unknown>,
  };
}

/** The sub-control panel contributed for a spec id, if any. */
export function useSubscriptionSubControls(
  specId: string,
): SubscriptionSubControlsComponent<unknown> | undefined {
  const extensions = useSlotExtensions(SubscriptionSubControlsSlot);
  return useMemo(
    () =>
      extensions.find((extension) => extension.metadata.specId === specId)
        ?.metadata.component,
    [extensions, specId],
  );
}
