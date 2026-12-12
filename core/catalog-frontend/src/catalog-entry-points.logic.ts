import { resolveRoute } from "@checkstack/common";
import {
  catalogConfigureHref,
  catalogRoutes,
  SystemTabIds,
} from "@checkstack/catalog-common";

/**
 * What a "jump into catalog management" link should do:
 * - `browse`: open the Systems page in Configure mode.
 * - `create`: open it with the "Add system" editor already open (Configure
 *   mode consumes `?action=create` once and clears it).
 */
export type CatalogManageIntent = "browse" | "create";

/** Href of the Systems Configure mode, optionally opening the create editor. */
export const catalogManageHref = ({
  intent = "browse",
}: { intent?: CatalogManageIntent } = {}): string =>
  catalogConfigureHref({ create: intent === "create" });

export interface CatalogEntryActions {
  /** Show the "Manage catalog" entry (management page reachable). */
  showManage: boolean;
  /** Show the "Add system" entry (caller may create systems). */
  showCreate: boolean;
}

/**
 * Which catalog-management entry points to offer, derived from the two
 * contract-backed verdicts:
 * - `canAccessManagement`: the global manage rule OR any team grant on a
 *   system (`useCanAccessType`) - matches the management route guard.
 * - `canCreateSystem`: the `createSystem` procedure verdict (global rule or a
 *   team `creator` grant).
 *
 * Nothing is shown while either verdict is still loading, so the buttons do
 * not flash in and out.
 */
export const resolveCatalogEntryActions = ({
  canAccessManagement,
  canCreateSystem,
  loading,
}: {
  canAccessManagement: boolean;
  canCreateSystem: boolean;
  loading: boolean;
}): CatalogEntryActions => {
  if (loading) return { showManage: false, showCreate: false };
  return {
    // Creating implies reaching the page the editor lives on.
    showManage: canAccessManagement || canCreateSystem,
    showCreate: canCreateSystem,
  };
};

/**
 * Where a freshly created system lands: its Checks tab, whose empty state
 * offers "Add a health check" pre-filled with the system (UX critic M5).
 */
export function newSystemNextStepHref({ systemId }: { systemId: string }): string {
  return resolveRoute(catalogRoutes.routes.systemTab, {
    systemId,
    tab: SystemTabIds.checks,
  });
}
