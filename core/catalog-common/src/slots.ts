import { pluginMetadata } from "./plugin-metadata";
import { createSlot } from "@checkstack/frontend-api";
import type { StatusKind } from "@checkstack/common";
import type { System } from "./types";

/**
 * Slot for adding actions to the catalog system configuration page.
 * Extensions receive the system ID and name.
 *
 * `visibleSystemIds` is every system id currently rendered in the list this row
 * belongs to (just `[systemId]` on a single-system surface). A filler that shows
 * per-system data (e.g. an assigned-health-check count) can bulk-fetch for the
 * whole visible set in ONE request keyed on that array, instead of one request
 * per row: every row receives the same ids, so identical-input queries dedupe.
 * This mirrors how {@link CatalogBrowseHealthSlot} passes `systemIds` for
 * bulk-fetching.
 *
 * @example
 * // In your plugin
 * import { CatalogSystemActionsSlot } from "@checkstack/catalog-common";
 *
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * extensions: [
 *   ext.slot(CatalogSystemActionsSlot, {
 *     id: "system-actions",
 *     component: ({ systemId, visibleSystemIds }) => (
 *       <MyAction systemId={systemId} visibleSystemIds={visibleSystemIds} />
 *     ),
 *   }),
 * ]
 */
export const CatalogSystemActionsSlot = createSlot<{
  systemId: string;
  systemName: string;
  /**
   * Every system id currently visible in this row's list. Lets a filler
   * bulk-fetch per-system data for the whole visible set in one deduped request
   * rather than an N+1 fan-out. On a single-system surface this is `[systemId]`.
   */
  visibleSystemIds: string[];
}>({
  plugin: pluginMetadata,
  id: "system-actions",
  // Mounted once per table row: re-render the fillers only when the row's
  // identity or the (memoized) visible list changes.
  contextKey: ({ systemId, systemName, visibleSystemIds }) => [
    systemId,
    systemName,
    visibleSystemIds,
  ],
});

/**
 * A per-row cell of the groups table.
 *
 * Mounted once per visible group row, so a filler must read for the whole table
 * at once: every row receives the same `visibleGroupIds`, so an identical-input
 * query is issued once and shared (the on-call plugin fills it with who is on
 * call).
 *
 * @example
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * ext.slot(CatalogGroupRowSlot, {
 *   id: "group-oncall",
 *   component: ({ groupId, visibleGroupIds }) => (
 *     <GroupOnCall groupId={groupId} visibleGroupIds={visibleGroupIds} />
 *   ),
 * });
 */
export const CatalogGroupRowSlot = createSlot<{
  groupId: string;
  groupName: string;
  /** Every group id currently visible in the table (stable between renders). */
  visibleGroupIds: string[];
}>({
  plugin: pluginMetadata,
  id: "group-row",
  contextKey: ({ groupId, groupName, visibleGroupIds }) => [
    groupId,
    groupName,
    visibleGroupIds,
  ],
});

/**
 * Slot for adding BULK actions to the catalog systems management list, rendered
 * in the multi-select action bar. Extensions receive the currently-selected
 * systems and an `onDone` callback to clear the selection after a successful
 * bulk operation. Mirrors {@link CatalogSystemActionsSlot} but for many systems
 * at once (e.g. "Scope selected systems to a team"). Catalog gains no
 * dependency on the filler.
 *
 * @example
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * extensions: [
 *   ext.slot(CatalogSystemBulkActionsSlot, {
 *     id: "system-bulk-actions",
 *     component: ({ systems, onDone }) => (
 *       <MyBulkAction systems={systems} onDone={onDone} />
 *     ),
 *   }),
 * ]
 */
export const CatalogSystemBulkActionsSlot = createSlot<{
  systems: Array<{ id: string; name: string }>;
  onDone: () => void;
}>({ plugin: pluginMetadata, id: "system-bulk-actions" });

/**
 * Slot for displaying system state badges.
 * Plugins use this to contribute state indicators (e.g., health status, maintenance status).
 * Extensions receive the system and should render badge components.
 *
 * @example
 * // In your plugin
 * import { SystemStateBadgesSlot } from "@checkstack/catalog-common";
 *
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * extensions: [
 *   ext.slot(SystemStateBadgesSlot, {
 *     id: "system-state-badge",
 *     component: ({ system }) => <MyStatusBadge systemId={system.id} />,
 *   }),
 * ]
 */
export const SystemStateBadgesSlot = createSlot<{
  system: System;
  /**
   * The system's ONE resolved status (the worst of its issue verdict and its
   * measured health), when the surface already has it (the Systems list). A
   * filler that reports a status (the health badge) shows this instead of its
   * own single input, so the badge never contradicts the Status column.
   * Omitted on surfaces that do not resolve a status; a filler then falls
   * back to its own data. Keep it a primitive: the slot's `contextKey` lets
   * rows bail out of re-rendering.
   */
  resolvedStatus?: StatusKind;
  /**
   * The surface already shows the system's status in a column of its own (the
   * Systems table), so a filler that only repeats that status (the health
   * badge) renders nothing; it still shows hints that add information.
   */
  statusShown?: boolean;
}>({
  plugin: pluginMetadata,
  id: "system-state-badges",
  // Mounted once per system row, and `system` is a fresh object whenever the
  // list refetches: key on what identifies and versions the record, not on the
  // object, so an unchanged row does not re-render its badges.
  contextKey: ({ system, resolvedStatus, statusShown }) => [
    system.id,
    system.name,
    String(system.updatedAt),
    resolvedStatus,
    statusShown,
  ],
});

/**
 * Catalog-owned health status vocabulary for the browse-view rollup. These are
 * the only values a slot filler may report through {@link CatalogBrowseHealthSlot}.
 *
 * This is deliberately catalog's OWN enum, not an import of healthcheck's
 * status enum: the catalog browse view must not depend on healthcheck. A filler
 * (e.g. healthcheck-frontend) maps its own status into these values. `"unknown"`
 * is never reported by a filler — it is the catalog-side default for a system
 * the filler did not report a status for (no health source, or no checks wired).
 */
export type CatalogHealthStatus = "healthy" | "degraded" | "unhealthy";

/**
 * The shape a {@link CatalogBrowseHealthSlot} filler reports back to the catalog
 * browse view: a per-system-id status map. Systems absent from the map are
 * treated as `"unknown"` by the rollup (NEVER as healthy).
 */
export type CatalogHealthStatuses = Record<string, CatalogHealthStatus>;

/**
 * Context passed to a {@link CatalogBrowseHealthSlot} filler.
 *
 * - `systemIds` — every system id currently visible in the browse view, so the
 *   filler can bulk-fetch their statuses in one request.
 * - `onStatuses` — the filler reports the resolved statuses here. The catalog
 *   browse view derives its group-level rollup (worst-of) and powers the health
 *   filter from this DATA, NOT from any rendered badge: healthy systems emit no
 *   badge, so "all healthy" can only be derived from the reported map.
 *
 * The filler renders nothing visible — it is a headless data boundary. Per-system
 * badges continue to come from {@link SystemStateBadgesSlot}.
 */
export interface CatalogBrowseHealthSlotContext {
  systemIds: string[];
  onStatuses: (statuses: CatalogHealthStatuses) => void;
  /**
   * Optional: the filler reports whether its bulk health fetch is still loading.
   * A consumer can use this to show a per-row loading placeholder in a health
   * column until the statuses arrive, instead of the badges popping in onto an
   * empty cell. Omitted-safe: consumers that only need the resolved statuses can
   * ignore it, and a filler that does not report it just never signals loading.
   */
  onLoading?: (loading: boolean) => void;
}

/**
 * Report the health of all systems on the catalog browse page at once, for its
 * status chips, group counts and health filter.
 *
 * - catalog-frontend only CONSUMES this slot: it renders the slot once (a headless
 *   data boundary) and feeds the reported statuses into its group rollups + health
 *   filter. When the slot is unfilled, group headers show counts only and the
 *   health filter is disabled — catalog stays fully functional with no health
 *   source installed.
 * - A plugin FILLS this slot to supply statuses (e.g. healthcheck-frontend wraps
 *   dashboard-frontend's existing SystemBadgeDataProvider and reports the
 *   bulk-fetched health via `onStatuses`). All cross-plugin coupling lives on the
 *   filler side; catalog gains no new dependency.
 *
 * @example
 * // In a health provider plugin
 * import { CatalogBrowseHealthSlot } from "@checkstack/catalog-common";
 *
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * extensions: [
 *   ext.slot(CatalogBrowseHealthSlot, {
 *     id: "catalog-browse-health",
 *     component: ({ systemIds, onStatuses }) => (
 *       <MyBulkHealthReporter systemIds={systemIds} onStatuses={onStatuses} />
 *     ),
 *   }),
 * ]
 */
export const CatalogBrowseHealthSlot =
  createSlot<CatalogBrowseHealthSlotContext>({ plugin: pluginMetadata, id: "browse-health" });

// The system-signal shapes are owned by the triage platform (a leaf package the
// platform plugins may depend on); catalog re-exports them for its existing
// consumers so the dependency points from catalog to triage, never the reverse.

/**
 * Context passed to a {@link CatalogBrowseDataBoundarySlot} filler.
 *
 * - `systemIds` — every system id currently rendered in the browse view.
 * - `groupIds` — every real group id currently rendered (excluding the
 *   ungrouped pseudo-section), so a filler that also serves group-level surfaces
 *   (e.g. a group's notification bell) can bulk-fetch for groups too.
 *
 * A filler renders its bulk-data PROVIDER around the boundary's `children` (the
 * whole browse tree), so every per-row/per-group component inside can read the
 * bulk data from the provider's context instead of fetching its own. Children
 * are supplied by the catalog-frontend boundary component, not by the filler.
 */
export interface CatalogBrowseDataBoundarySlotContext {
  systemIds: string[];
  groupIds: string[];
}

/**
 * Wrap the catalog browse page in a provider that loads your data for all its
 * rows in one request, so what you add per row fetches nothing itself.
 *
 * Every system row and group header mounts small contributions (state badges via
 * {@link SystemStateBadgesSlot}, a notification bell, ...) that would each fetch
 * their own data — one request per row. A plugin FILLS this slot with a
 * component that WRAPS the boundary's `children` (the entire browse tree) in a
 * bulk-data PROVIDER keyed on the whole visible `systemIds`/`groupIds` set; the
 * per-row contributions inside then read from that provider's React context and
 * issue no per-row request. catalog-frontend only renders the boundary (folding
 * every registered filler around the tree, so multiple providers nest and the
 * tree renders exactly once); all cross-plugin coupling lives on the filler
 * side, so catalog gains no dependency on any provider plugin. When no filler is
 * installed the boundary renders the tree as-is and each contribution falls back
 * to its own fetch — catalog stays fully functional.
 *
 * The filler component receives {@link CatalogBrowseDataBoundarySlotContext}
 * plus React `children` (typed optional so it stays assignable to the slot
 * context) and MUST render `children` exactly once inside its provider.
 *
 * @example
 * // In a data-provider plugin (e.g. dashboard-frontend)
 * import {
 *   CatalogBrowseDataBoundarySlot,
 *   type CatalogBrowseDataBoundarySlotContext,
 * } from "@checkstack/catalog-common";
 * import type { ReactNode } from "react";
 *
 * const Boundary = ({
 *   systemIds,
 *   children,
 * }: CatalogBrowseDataBoundarySlotContext & { children?: ReactNode }) => (
 *   <MyBulkDataProvider systemIds={systemIds}>{children}</MyBulkDataProvider>
 * );
 *
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * extensions: [
 *   ext.slot(CatalogBrowseDataBoundarySlot, {
 *     id: "catalog-browse-boundary",
 *     component: Boundary,
 *   }),
 * ]
 */
export const CatalogBrowseDataBoundarySlot =
  createSlot<CatalogBrowseDataBoundarySlotContext>({ plugin: pluginMetadata, id: "browse-data-boundary" });

