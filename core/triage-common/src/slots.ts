import type React from "react";
import { createSlot } from "@checkstack/frontend-api";
import type { WallLinkView, WallViewPayload } from "./wall";

/**
 * Frontend extension points of the wall-link pages. Triage is a platform
 * plugin and cannot import the plugins that own dashboards or environments
 * (dependency direction), so those plugins FILL these slots instead.
 */

// --- Environment picker (filled by the catalog) -----------------------------

/** Props of the environment picker a Home wall link offers. */
export interface WallLinkEnvironmentPickerProps {
  /** The picked environment id; `undefined` = all environments. */
  value: string | undefined;
  onChange: (environmentId: string | undefined) => void;
  /** Id of the element labelling the control (accessibility). */
  labelledBy?: string;
}

/**
 * The environment picker of the create-wall-link dialog. The catalog fills it
 * (it owns environments); with no filler the dialog shows no picker and the
 * link covers every environment.
 */
export const WallLinkEnvironmentPickerSlot =
  createSlot<WallLinkEnvironmentPickerProps>("triage.wallLink.environmentPicker");

// --- Non-Home views (filled by the dashboards plugin) -----------------------

/** What a view contributes to the create dialog: its target picker. */
export interface WallLinkTargetPickerProps {
  /** The picked target id (a dashboard id); `undefined` = nothing picked. */
  value: string | undefined;
  onChange: (args: { id: string | undefined; name?: string }) => void;
  labelledBy?: string;
  /**
   * Reports whether the picker has anything to offer (`false` when the caller
   * can see no targets, e.g. no dashboards). The dialog disables Create link
   * while it is `false`; the picker itself shows the empty hint.
   */
  onAvailabilityChange?: (available: boolean) => void;
}

/** Metadata of a {@link WallLinkViewSlot} extension. */
export interface WallLinkViewMetadata {
  /** The wall-link view this extension handles, e.g. `dashboard`. */
  view: Exclude<WallLinkView, "home">;
  /** Sentence-case label of the choice in the create dialog ("Dashboard"). */
  label: string;
  /** Sort position among the views (lower first). */
  order?: number;
  /** The create dialog's target picker for this view (a dashboard picker). */
  TargetPicker: React.ComponentType<WallLinkTargetPickerProps>;
}

/** Props of the component that renders a non-Home view on the public wall. */
export interface WallLinkViewProps {
  view: WallViewPayload;
  /** When the data was last fetched successfully. */
  lastUpdatedAt: Date | undefined;
  /** Set when fresh data stopped arriving. */
  pausedAt: Date | null;
}

/**
 * Renders a non-Home wall link on the anonymous wall page, and supplies the
 * dialog's target picker. The dashboards plugin fills it for `dashboard`.
 */
export const WallLinkViewSlot = createSlot<
  WallLinkViewProps,
  WallLinkViewMetadata
>("triage.wallLink.view");
