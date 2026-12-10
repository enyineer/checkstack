import { createSlot, type Extension } from "@checkstack/frontend-api";
import type { AccessRule } from "@checkstack/common";
import type { System } from "./types";
import type { SystemSituation } from "./system-situation";

/**
 * Frontend contract of the system hub page (`/systems/:systemId/:tab?`).
 *
 * catalog OWNS the page and these slots; every domain plugin contributes its
 * own tab (or a section of another plugin's tab), an Overview card, header
 * actions, Settings sections and rail sections. catalog-frontend imports no
 * domain plugin to build the page - it only renders what the slots carry.
 *
 * Rules every contributor follows (see the "System hub" section of the
 * frontend extension-points docs):
 * - `useTabState` issues AT MOST ONE per-system query, ideally the same query
 *   (same TanStack key) the tab body already issues, so probing every tab costs
 *   no extra request on a warm cache and never fans out per item.
 * - A tab is visible when it has content OR (the caller can manage the system
 *   AND the tab is configurable). Overview and Settings are always visible.
 * - Counts: `count` is the grey total, `problemCount` the red numerator.
 */

/** URL-safe tab id; becomes `/systems/:systemId/:tab`. */
export type SystemTabId = string;

/** Pattern every tab id must match (URL segment, stable, lowercase). */
export const SYSTEM_TAB_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

/** Whether `id` is a valid {@link SystemTabId}. */
export function isValidSystemTabId(id: string): boolean {
  return SYSTEM_TAB_ID_PATTERN.test(id);
}

/**
 * Well-known tab ids, so a co-contributor (e.g. maintenance adding a section to
 * the Incidents tab) and deep links agree without importing the owner plugin.
 */
export const SystemTabIds = {
  overview: "overview",
  checks: "checks",
  slos: "slos",
  incidents: "incidents",
  anomalies: "anomalies",
  signals: "signals",
  dependencies: "dependencies",
  dashboards: "dashboards",
  automations: "automations",
  settings: "settings",
} as const;
export type WellKnownSystemTabId = (typeof SystemTabIds)[keyof typeof SystemTabIds];

/** Input of a tab's (or section's) state hook. */
export interface SystemTabStateInput {
  systemId: string;
  /** Global environment picker value; null = all environments. */
  environmentId: string | null;
  /** The caller can manage THIS system (global rule or team grant). */
  canManageSystem: boolean;
}

/** What a tab reports about itself for the tab bar. */
export interface SystemTabState {
  /** false = no content and nothing to configure for this caller: hidden. */
  visible: boolean;
  /** Grey total, e.g. 4 checks. Omit for no count. */
  count?: number;
  /** Red outlined numerator ("1/4"); 0 or omitted renders the total only. */
  problemCount?: number;
  /** Initial load only (TanStack `isLoading`), never background refetches. */
  loading: boolean;
}

/** "View all in <global index>" link of a tab, pre-filtered to the system. */
export interface SystemTabGlobalLink {
  /** Resolved path of the global index, pre-filtered to this system. */
  href: string;
  /** Link text, e.g. "All health checks". */
  label: string;
  /** Rule needed to open `href`; without it the link renders as text. */
  accessRule?: AccessRule;
}

/** Context passed to a tab body and to a tab section. */
export interface SystemTabContext {
  system: System;
  situation: SystemSituation | undefined;
  environmentId: string | null;
  canManageSystem: boolean;
  /** Remaining path after the tab segment (e.g. a check id); null = none. */
  subPath: string | null;
}

/**
 * What the hub shows INSTEAD of the tab body when a manager opens a
 * configurable tab that has no content, so no tab renders blank. The call to
 * action is borrowed from a {@link SystemActionsSlot} contribution, named by
 * the extension itself (not by an id string), so its label, target and access
 * gate come from the one place that already knows who may create the thing
 * (`useProcedureAccess` on the create procedure); with no action visible the
 * text renders alone.
 */
export interface SystemTabEmptyState {
  /** "No health checks yet". */
  title: string;
  /** One sentence on what the tab will show once there is something. */
  description: string;
  /**
   * The `SystemActionsSlot` extension used as the call to action: the value
   * `ext.metadata(SystemActionsSlot, ...)` returned, declared before the tab.
   * A reference, not an id string, so a typo or a deleted action is a type
   * error. Its (persisted) full id is what the hub matches against the
   * reported actions.
   */
  action?: Extension<typeof SystemActionsSlot>;
}

interface SystemTabMetadataBase {
  id: SystemTabId;
  label: string;
  /** Ascending; core tabs use 10..90 in steps of 10. */
  order: number;
  /** "end" pins the tab to the right edge (Settings). */
  pinned?: "end";
  /** Coarse read gate; the tab is hidden without it. */
  readAccess?: AccessRule;
  /**
   * Shown to a manager of the system even when empty (with an empty-state
   * call to action). Read-only viewers never see an empty tab.
   */
  configurable?: boolean;
  /**
   * Shared "add the first X" empty state the hub renders for a manager when
   * the tab (and every section added to it) has no content. Declare it when
   * the tab body renders nothing or blank while empty; a body with its own
   * empty state may omit it.
   */
  emptyState?: SystemTabEmptyState;
  /** Pure function (no hooks) building the "View all in ..." link. */
  globalLink?: (input: {
    systemId: string;
    systemName: string;
  }) => SystemTabGlobalLink | null;
}

/** Metadata of a {@link SystemTabsSlot} contribution. */
export type SystemTabMetadata =
  | (SystemTabMetadataBase & {
      kind?: "owned";
      /**
       * Hook returning the tab's state. MUST issue at most ONE per-system
       * query (or reuse one the tab body / a badge already issues, so the
       * TanStack key dedupes) - never a list fan-out. The page calls it inside
       * a dedicated probe component per tab, so hook order stays stable.
       */
      useTabState: (input: SystemTabStateInput) => SystemTabState;
    })
  | (SystemTabMetadataBase & {
      /** No data of its own; visible iff any section for this id is. */
      kind: "container";
    });

/** One tab of the system hub: the component is the tab body. */
export const SystemTabsSlot = createSlot<SystemTabContext, SystemTabMetadata>(
  "plugin.catalog.system-tabs",
);

/** Metadata of a {@link SystemTabSectionsSlot} contribution. */
export interface SystemTabSectionMetadata {
  /** The tab the section renders in (a well-known id or another plugin's). */
  tabId: SystemTabId;
  order: number;
  title?: string;
  readAccess?: AccessRule;
  /** Same contract as `useTabState`; counts are summed into the tab badge. */
  useSectionState: (input: SystemTabStateInput) => SystemTabState;
}

/** A section a second plugin adds to another plugin's (or a container) tab. */
export const SystemTabSectionsSlot = createSlot<
  SystemTabContext,
  SystemTabSectionMetadata
>("plugin.catalog.system-tab-sections");

/** Context passed to an Overview summary card. */
export interface SystemOverviewCardContext {
  system: System;
  environmentId: string | null;
  /** Href of the owning tab, for the card header link. */
  tabHref: string;
  /**
   * Report initial loading, tagged with a stable `sourceId`; the Overview
   * reveals its cards together once every card has settled.
   */
  onLoadingChange: (sourceId: string, loading: boolean) => void;
}

/** Metadata of a {@link SystemOverviewCardsSlot} contribution. */
export interface SystemOverviewCardMetadata {
  /** The tab the card summarises (its header links there). */
  tabId: SystemTabId;
  order: number;
  width: "full" | "half";
  readAccess?: AccessRule;
}

/**
 * Overview summary cards (heartbeat strips, SLO rulers, compact open-incident
 * lists). A card renders nothing when it has nothing to say.
 */
export const SystemOverviewCardsSlot = createSlot<
  SystemOverviewCardContext,
  SystemOverviewCardMetadata
>("plugin.catalog.system-overview-cards");

/** What a {@link SystemActionMetadata.useAction} hook returns. */
export interface SystemActionState {
  visible: boolean;
  label: string;
  href?: string;
  onSelect?: () => void;
  /** Shows the item disabled with a reason instead of hiding it. */
  disabledReason?: string;
}

/** Metadata of a {@link SystemActionsSlot} contribution. */
export interface SystemActionMetadata {
  /** "menu" = header overflow item; "primary" = banner primary candidate. */
  placement: "menu" | "primary";
  /** Higher wins for primary; ascending order for menu items. */
  priority: number;
  group?: "respond" | "monitor" | "manage" | "danger";
  useAction: (input: {
    system: System;
    situation: SystemSituation | undefined;
  }) => SystemActionState;
}

/**
 * Header overflow actions and banner primary candidates ("Declare incident",
 * "Open INC-208", "Add health check", ...). Headless: the page renders the
 * menu from the metadata, the component is not mounted.
 */
export const SystemActionsSlot = createSlot<
  { system: System },
  SystemActionMetadata
>("plugin.catalog.system-actions-menu");

/** Context of a {@link SystemSettingsSectionsSlot} section. */
export interface SystemSettingsSectionContext {
  system: System;
  canManageSystem: boolean;
  isGitOpsLocked: boolean;
}

/**
 * Sections of the hub's Settings tab (ownership and access, assistant memory,
 * notification subscription, GitOps provenance, ...).
 */
export const SystemSettingsSectionsSlot = createSlot<
  SystemSettingsSectionContext,
  { order: number; title: string; readAccess?: AccessRule }
>("plugin.catalog.system-settings-sections");

/** Extra right-rail sections (e.g. a future on-call integration). */
export const SystemRailSectionsSlot = createSlot<
  { system: System; situation: SystemSituation | undefined },
  { order: number; title: string }
>("plugin.catalog.system-rail-sections");

/**
 * Order the tabs for the tab bar: ascending `order`, `pinned: "end"` tabs last
 * (also by `order`), ties broken by id so the bar is stable.
 */
export function orderSystemTabs<T extends Pick<SystemTabMetadataBase, "id" | "order" | "pinned">>(
  tabs: readonly T[],
): T[] {
  return tabs.toSorted((a, b) => {
    const aEnd = a.pinned === "end" ? 1 : 0;
    const bEnd = b.pinned === "end" ? 1 : 0;
    if (aEnd !== bEnd) return aEnd - bEnd;
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Tab visibility rule: content OR (manager AND configurable). Overview and
 * Settings are always visible.
 */
export function isSystemTabVisible({
  id,
  hasContent,
  configurable,
  canManageSystem,
}: {
  id: SystemTabId;
  hasContent: boolean;
  configurable: boolean;
  canManageSystem: boolean;
}): boolean {
  if (id === SystemTabIds.overview || id === SystemTabIds.settings) return true;
  return hasContent || (canManageSystem && configurable);
}
