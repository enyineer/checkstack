import { useBreadcrumbLabel } from "@checkstack/frontend-api";
import { automationRoutes } from "@checkstack/automation-common";

/**
 * Name the automation's crumb (`Automations > <name> > Runs`) on the edit page
 * and every page under it, instead of the static "Automation" label.
 */
export function useAutomationCrumbLabel({
  name,
}: {
  name: string | undefined;
}): void {
  useBreadcrumbLabel({
    routeId: automationRoutes.routes.edit.id,
    label: name?.trim() ? name : undefined,
  });
}
