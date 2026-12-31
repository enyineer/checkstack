import { resolveRoute } from "@checkstack/common";
import { catalogRoutes, SystemTabIds } from "@checkstack/catalog-common";

/** The `?action=` value that opens the editor's add form on arrival. */
export const ADD_DEPENDENCY_INTENT = "add";

/**
 * Href of the system's Dependencies tab with the add form open. The hub shows
 * the tab body (not its empty state) for a deep link that carries an intent,
 * so the empty-state call to action lands on the form it names.
 */
export function addDependencyHref({ systemId }: { systemId: string }): string {
  return `${resolveRoute(catalogRoutes.routes.systemTab, {
    systemId,
    tab: SystemTabIds.dependencies,
  })}?action=${ADD_DEPENDENCY_INTENT}`;
}

/** Whether the URL asks the editor to open its add form. */
export function wantsAddForm({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): boolean {
  return searchParams.get("action") === ADD_DEPENDENCY_INTENT;
}
