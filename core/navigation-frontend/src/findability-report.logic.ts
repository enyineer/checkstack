import { NO_VALUE } from "@checkstack/ui";
import { resolveText, type IaPlacement } from "@checkstack/common";
import { HOME_ROUTE_ID } from "./findability.logic";

/** The route fields a label is read from (structural, for tests). */
export interface LabelledRoute {
  id: string;
  ia?: IaPlacement;
}

/**
 * Name of a page in the report: its label in the menu. A page whose plugin is
 * gone says so; an id is never shown. Pure.
 */
export function routeLabel({
  routeId,
  routes,
}: {
  routeId: string;
  routes: readonly LabelledRoute[];
}): string {
  if (routeId === HOME_ROUTE_ID) return "Home";
  if (routeId === "") return "Unknown page";
  const route = routes.find((candidate) => candidate.id === routeId);
  if (!route) return "Removed page";
  if (route.ia && "label" in route.ia && route.ia.label) return resolveText(route.ia.label);
  return "Page without a name";
}

/** Compact duration for the report ("850 ms", "12 s", "3.5 min"). Pure. */
export function formatReachTime(ms: number | null): string {
  if (ms === null) return NO_VALUE;
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

/** Report windows offered on the settings page (days). */
export const REPORT_WINDOWS = ["7", "30", "90"] as const;
export type ReportWindow = (typeof REPORT_WINDOWS)[number];
