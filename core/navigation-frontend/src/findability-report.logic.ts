import type { IaPlacement } from "@checkstack/common";
import { HOME_ROUTE_ID } from "./findability.logic";

/** The route fields a label is read from (structural, for tests). */
export interface LabelledRoute {
  id: string;
  title?: string;
  ia?: IaPlacement;
}

/**
 * Human label for a route id in the report: the route's title, else its IA
 * label, else the raw id (a route of a plugin that is no longer installed).
 * Pure.
 */
export function routeLabel({
  routeId,
  routes,
}: {
  routeId: string;
  routes: readonly LabelledRoute[];
}): string {
  if (routeId === HOME_ROUTE_ID) return "Home";
  if (routeId === "") return "No matching page";
  const route = routes.find((candidate) => candidate.id === routeId);
  if (!route) return routeId;
  if (route.title) return route.title;
  if (route.ia && "label" in route.ia && route.ia.label) return route.ia.label;
  return routeId;
}

/** Compact duration for the report ("850 ms", "12 s", "3.5 min"). Pure. */
export function formatReachTime(ms: number | null): string {
  if (ms === null) return "-";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

/** Retention choices offered on the settings page (days). */
export const RETENTION_CHOICES: readonly number[] = [7, 30, 90, 180, 365];

/** Report windows offered on the settings page (days). */
export const REPORT_WINDOWS = ["7", "30", "90"] as const;
export type ReportWindow = (typeof REPORT_WINDOWS)[number];
