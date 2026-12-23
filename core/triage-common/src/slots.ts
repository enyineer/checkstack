import { pluginMetadata } from "./plugin-metadata";
import type React from "react";
import { createSlot, type SlotOrdering } from "@checkstack/frontend-api";
import type { Text } from "@checkstack/common";
import type { TriageGroup, TriageScope } from "./schemas";
import type { WallLinkScope, WallLinkView, WallViewPayload } from "./wall";

// --- Home's "Needs attention" table (filled by any plugin) ------------------

/** Context of a {@link TriageSummarySlot} filler. */
export interface TriageSummaryContext {
  /** The scope Home shows (Starred / My teams / All). */
  scope: TriageScope;
  /** The top bar's environment; `undefined` = every environment. */
  environmentId: string | undefined;
}

/**
 * Extra items in the summary strip above Home's "Needs attention" table, after
 * the Down / Degraded / Watch / Up counts. A filler renders one
 * compact inline item (a count, a link) or nothing. The context only changes
 * when the scope or the environment does.
 *
 * To add PROBLEMS to the table, do not use this slot: contribute an issue
 * source through the backend `triageIssueSourceExtensionPoint` instead.
 */
export const TriageSummarySlot = createSlot<TriageSummaryContext>({ plugin: pluginMetadata, id: "home.summary" });

/** Context of a {@link TriageOwnerAssignSlot} filler. */
export interface TriageOwnerAssignContext {
  systemId: string;
  systemName: string;
  /**
   * Ids of EVERY system Home's table lists, sorted and referentially stable
   * between renders. A filler that needs an access verdict resolves it ONCE
   * over this list (`useResourceAccess({ resourceIds: visibleSystemIds })`):
   * every row then shares one deduped query instead of one per row.
   */
  visibleSystemIds: readonly string[];
}

/**
 * The "Assign" action next to "No owner" in Home's owner column. The catalog
 * fills it (it owns ownership): a link to the system's ownership settings,
 * rendered ONLY when the caller may manage that system. With no filler, or for
 * a caller who may not manage the system, the row just says "No owner".
 * Mounted for ownerless rows only; keep it lean (see the per-row slot rule).
 */
export const TriageOwnerAssignSlot = createSlot<TriageOwnerAssignContext>({ plugin: pluginMetadata, id: "home.owner-assign" });

/** Context of a {@link TriageGroupActionsSlot} or {@link TriageGroupDetailSlot} filler. */
export interface TriageGroupContext {
  /**
   * The system's group as `triage.getIssues` returned it. The same object
   * reference while the group is unchanged, so fillers re-render only when it
   * does.
   */
  group: TriageGroup;
}

/**
 * Extra actions of one system in Home's table, next to Acknowledge and Snooze
 * in the EXPANDED row. A filler renders buttons (`size="sm"`) or nothing, and
 * gates itself on its own contract (`useGatedMutation`). Mounted only for
 * expanded rows, so it costs nothing for collapsed ones; keep it lean anyway
 * (no per-row queries; see the performance rule on per-row slot fillers).
 */
export const TriageGroupActionsSlot = createSlot<TriageGroupContext>({ plugin: pluginMetadata, id: "home.group-actions" });

/**
 * Extra content at the bottom of an EXPANDED row of Home's table, below the
 * system's issue list (a runbook link, a recent deploy, an on-call name). A
 * filler renders nothing when it has nothing to say. Mounted only for expanded
 * rows.
 */
export const TriageGroupDetailSlot = createSlot<TriageGroupContext>({ plugin: pluginMetadata, id: "home.group-detail" });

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
  createSlot<WallLinkEnvironmentPickerProps>({ plugin: pluginMetadata, id: "wall-link.environment-picker" });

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
export interface WallLinkViewMetadata extends SlotOrdering {
  /** The wall-link view this extension handles: the qualified id, e.g. `dashboards.dashboard`. */
  viewId: WallLinkView;
  /** Sentence-case label of the choice in the create dialog ("Dashboard"). */
  label: Text;
  /**
   * The scope a link to the picked target freezes (a dashboard view returns
   * `{ kind: "dashboard", dashboardId }`). The view owns its scope's shape;
   * triage only stores it and hands it back to the view's backend provider.
   */
  scopeOf: (args: { targetId: string }) => WallLinkScope;
  /**
   * The target a stored scope of this view points at (the inverse of
   * {@link scopeOf}), so the manager list can name it ("Dashboard: Ops").
   * `undefined` when the scope is not this view's.
   */
  targetIdOf: (args: { scope: WallLinkScope }) => string | undefined;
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
>({ plugin: pluginMetadata, id: "wall-link.view" });
