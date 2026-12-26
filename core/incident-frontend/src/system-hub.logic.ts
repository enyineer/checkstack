import { incidentCreateHref } from "./pages/incidentEditor.logic";
import type {
  SystemSituation,
  SystemSituationIncident,
  SystemTabState,
} from "@checkstack/catalog-common";

/**
 * The ONE query input the Incidents tab body and its state probe share, so
 * the badge costs no extra request.
 */
export function systemIncidentsQueryInput({ systemId }: { systemId: string }) {
  return { systemId, includeResolved: true } as const;
}

/**
 * Tab-bar state of the Incidents tab: it counts what is open. A total beside it
 * ("1/2") told nobody what the two numbers were.
 */
export function incidentsTabState({
  incidents,
  loading,
}: {
  incidents: ReadonlyArray<{ status: string }> | undefined;
  loading: boolean;
}): SystemTabState {
  const list = incidents ?? [];
  const open = list.filter((incident) => incident.status !== "resolved").length;
  return {
    visible: list.length > 0,
    ...(open > 0 ? { problemCount: open } : {}),
    loading,
  };
}

/**
 * The incident the banner's "Open INC-n" action targets: one that forces the
 * system status first, otherwise the most recently updated open incident.
 */
export function pickBannerIncident({
  situation,
}: {
  situation: SystemSituation | undefined;
}): SystemSituationIncident | undefined {
  const incidents = situation?.response.incidents ?? [];
  if (incidents.length === 0) return undefined;
  const forcing = incidents.find((incident) => incident.forcesStatus);
  if (forcing) return forcing;
  return incidents.toSorted(
    (a, b) =>
      (b.lastUpdateAt?.getTime() ?? 0) - (a.lastUpdateAt?.getTime() ?? 0),
  )[0];
}

/**
 * Whether the banner should offer "Report incident": the system is down or
 * degraded and nobody has declared one yet.
 */
export function shouldOfferDeclare({
  situation,
}: {
  situation: SystemSituation | undefined;
}): boolean {
  if (!situation) return false;
  const status = situation.status;
  const failing = status === "down" || status === "degraded";
  return failing && situation.response.incidents.length === 0;
}

/** Href of the full-page "Report incident" editor, with the system pre-selected. */
export function declareIncidentHref({ systemId }: { systemId: string }): string {
  return incidentCreateHref({ systemIds: [systemId] });
}
