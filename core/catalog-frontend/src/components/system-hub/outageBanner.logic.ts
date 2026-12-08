import type { StatusKind } from "@checkstack/common";
import { resolveSystemStatus } from "@checkstack/triage-common";
import type { SystemSituation } from "@checkstack/catalog-common";

/** Compact duration: "45 s", "34 min", "2 h 5 min", "3 d 4 h". */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days} d` : `${days} d ${restHours} h`;
}

/** "6 min ago" / "just now". */
export function formatAgoLong({ from, now }: { from: Date; now: Date }): string {
  const ms = now.getTime() - from.getTime();
  if (ms < 60_000) return "just now";
  return `${formatDuration(ms)} ago`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Statuses that raise the banner. Up, no data and paused stay quiet. */
const BANNER_STATUSES = new Set<StatusKind>(["down", "degraded", "maintenance"]);

/** The banner's content, or null when the system needs no banner. */
export interface OutageBannerModel {
  status: StatusKind;
  /** "Down for 34 min · since 13:48 in production" / "In maintenance until 15:00 · Database upgrade". */
  headline: string;
  /** "https /health from 3 of 3 regions · HTTP 503"; null when nothing is failing. */
  failing: string | null;
  /** "INC-208 investigating · updated 6 min ago"; null without an open incident. */
  response: string | null;
  /** "4 dependent systems · 1 status page component"; null when nothing else is affected. */
  reach: string | null;
}

/**
 * The system's status on its page (PLAN D10 and the one status model): the
 * worst of triage's issue verdict and what the hub's own rollup measured
 * (`resolveSystemStatus`), so the header agrees with the Systems list, Home
 * and the wall. `triageStatus` is `null` when triage reports no problem issue
 * for the system (a minor incident is neutral); `undefined` means triage is
 * unavailable (no access, still loading, failed): the hub's rollup stands
 * alone.
 */
export function resolveBannerStatus({
  triageStatus,
  situationStatus,
}: {
  triageStatus: StatusKind | null | undefined;
  situationStatus: StatusKind | undefined;
}): StatusKind | undefined {
  if (triageStatus === undefined) return situationStatus;
  return resolveSystemStatus({
    issueStatus: triageStatus,
    healthStatus: situationStatus,
  });
}

function headline({
  status,
  situation,
  now,
  formatTime,
}: {
  status: StatusKind;
  situation: SystemSituation | undefined;
  now: Date;
  formatTime: (date: Date) => string;
}): string {
  if (status === "maintenance") {
    const window = situation?.response.maintenances.find(
      (maintenance) => maintenance.startsAt.getTime() <= now.getTime(),
    );
    if (!window) return "In maintenance";
    const until = window.endsAt ? ` until ${formatTime(window.endsAt)}` : "";
    return `In maintenance${until} · ${window.title}`;
  }
  const word = status === "down" ? "Down" : "Degraded";
  if (!situation?.since) return word;
  const since = situation.since;
  const environment = situation.environments.find(
    (env) => env.environmentId === situation.sinceEnvironmentId,
  );
  const where = environment ? ` in ${environment.name}` : "";
  return `${word} for ${formatDuration(now.getTime() - since.getTime())} · since ${formatTime(since)}${where}`;
}

function failingLine(situation: SystemSituation | undefined): string | null {
  const worst = situation?.failing[0];
  if (!worst) return null;
  const parts: string[] = [];
  const locations = worst.locations;
  parts.push(
    locations && locations.total > 0
      ? `${worst.name} from ${locations.failing} of ${plural(locations.total, "location", "locations")}`
      : worst.name,
  );
  if (worst.lastResult) parts.push(worst.lastResult);
  const more = (situation?.failing.length ?? 0) - 1;
  if (more > 0) parts.push(`${more} more failing`);
  return parts.join(" · ");
}

function responseLine({
  situation,
  now,
}: {
  situation: SystemSituation | undefined;
  now: Date;
}): string | null {
  const incidents = situation?.response.incidents ?? [];
  const incident =
    incidents.find((candidate) => candidate.forcesStatus) ?? incidents[0];
  if (!incident) return null;
  const updated = incident.lastUpdateAt
    ? ` · updated ${formatAgoLong({ from: incident.lastUpdateAt, now })}`
    : "";
  const more = incidents.length > 1 ? ` · ${incidents.length - 1} more open` : "";
  return `${incident.reference} ${incident.status}${updated}${more}`;
}

function reachLine(situation: SystemSituation | undefined): string | null {
  if (!situation) return null;
  const { downstream, hiddenDownstreamCount, statusPageComponents } =
    situation.reach;
  const systems = downstream.length + hiddenDownstreamCount;
  const parts: string[] = [];
  if (systems > 0) {
    parts.push(plural(systems, "dependent system", "dependent systems"));
  }
  if (statusPageComponents.length > 0) {
    parts.push(
      plural(
        statusPageComponents.length,
        "status page component",
        "status page components",
      ),
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

const defaultFormatTime = (date: Date) =>
  date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/**
 * Build the outage banner: shown for down, degraded and maintenance only.
 * Every fact comes from ONE situation read; the status itself from triage.
 */
export function buildOutageBanner({
  status,
  situation,
  now,
  formatTime = defaultFormatTime,
}: {
  status: StatusKind | undefined;
  situation: SystemSituation | undefined;
  now: Date;
  formatTime?: (date: Date) => string;
}): OutageBannerModel | null {
  if (!status || !BANNER_STATUSES.has(status)) return null;
  return {
    status,
    headline: headline({ status, situation, now, formatTime }),
    failing: status === "maintenance" ? null : failingLine(situation),
    response: responseLine({ situation, now }),
    reach: status === "maintenance" ? null : reachLine(situation),
  };
}
