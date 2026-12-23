import { formatDuration } from "@checkstack/common";
import { formatRelativeTime } from "@checkstack/ui";
import type { IncidentSeverity } from "@checkstack/incident-common";
import { incidentSeverityRank, presentIncidentSeverity } from "../utils/badges.logic";

/** Lines Home shows before "N more". */
export const HOME_INCIDENT_LINE_LIMIT = 3;

/**
 * An incident has no expected update cadence in its model yet, so every
 * incident is overdue for an update after this long without one.
 */
export const STALE_UPDATE_AFTER_MS = 30 * 60_000;

/** The slice of an incident the home line reads. */
export interface HomeIncidentInput {
  id: string;
  reference: string;
  title: string;
  severity: IncidentSeverity;
  createdAt: Date | string;
}

/** What one line shows. */
export interface HomeIncidentLine {
  id: string;
  reference: string;
  title: string;
  severity: IncidentSeverity;
  /** "Major". */
  impactLabel: string;
  /** "34 min": since the incident was declared. */
  ageText: string;
  /** "no update for 1 h 1 min", or "updated 5 min ago" when fresh. */
  updateText: string;
  /** The last update is older than the cadence: shown highlighted. */
  stale: boolean;
}

const minutes = ({ ms }: { ms: number }): string =>
  formatDuration({ ms: Math.max(0, ms), style: "compact", smallest: "min", maxParts: 2 });

/**
 * Wording and staleness of one active incident. `lastUpdateAt` is the newest
 * update's time; an incident with no update is measured from its creation.
 */
export function incidentLineView({
  incident,
  lastUpdateAt,
  now,
  staleAfterMs = STALE_UPDATE_AFTER_MS,
}: {
  incident: HomeIncidentInput;
  lastUpdateAt?: Date | string | null;
  now: Date;
  staleAfterMs?: number;
}): HomeIncidentLine {
  const createdMs = new Date(incident.createdAt).getTime();
  const lastMs = lastUpdateAt ? new Date(lastUpdateAt).getTime() : createdMs;
  const sinceUpdate = now.getTime() - Math.max(lastMs, createdMs);
  const stale = sinceUpdate > staleAfterMs;
  return {
    id: incident.id,
    reference: incident.reference,
    title: incident.title,
    severity: incident.severity,
    impactLabel: presentIncidentSeverity(incident.severity).label,
    ageText: minutes({ ms: now.getTime() - createdMs }),
    updateText: stale
      ? `no update for ${minutes({ ms: sinceUpdate })}`
      : `updated ${formatRelativeTime(now.getTime() - sinceUpdate, { now })}`,
    stale,
  };
}

/** The newest update time per incident id from a bulk updates read. */
export function latestUpdateTimes({
  updates,
}: {
  updates: Record<string, ReadonlyArray<{ createdAt: Date | string }>>;
}): Map<string, Date> {
  const result = new Map<string, Date>();
  for (const [incidentId, list] of Object.entries(updates)) {
    let newest = 0;
    for (const update of list) {
      newest = Math.max(newest, new Date(update.createdAt).getTime());
    }
    if (newest > 0) result.set(incidentId, new Date(newest));
  }
  return result;
}

/**
 * The lines to show and how many are left out: most severe first, then the
 * most recently declared. `total` is the server's count of every active
 * incident the caller may read (the page may hold fewer).
 */
export function pickHomeIncidents<T extends HomeIncidentInput>({
  incidents,
  total,
  limit = HOME_INCIDENT_LINE_LIMIT,
}: {
  incidents: readonly T[];
  total: number;
  limit?: number;
}): { shown: T[]; more: number } {
  const sorted = incidents.toSorted(
    (a, b) =>
      incidentSeverityRank[a.severity] - incidentSeverityRank[b.severity] ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const shown = sorted.slice(0, limit);
  return { shown, more: Math.max(0, Math.max(total, incidents.length) - shown.length) };
}
