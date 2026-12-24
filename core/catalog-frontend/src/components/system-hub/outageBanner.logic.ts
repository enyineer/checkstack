import { formatClockTime, formatRelativeTime } from "@checkstack/ui";
import {
  compareStatusWorstFirst,
  formatDuration,
  type StatusKind,
} from "@checkstack/common";
import { resolveSystemStatus, type TriageIssue } from "@checkstack/triage-common";
import type { SystemSituation } from "@checkstack/catalog-common";

/** An outage length in the shared compact style: "45 s", "34 min", "2 h 5 min". */
function outageDuration(ms: number): string {
  return formatDuration({ ms: Math.max(0, ms), style: "compact", smallest: "s" });
}

/** "identified" -> "Identified" (a fallback; contributors send a label). */
function sentenceCase(value: string): string {
  const spaced = value.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Statuses that raise the banner. Up, no data and paused stay quiet. */
const BANNER_STATUSES = new Set<StatusKind>(["down", "degraded", "maintenance"]);

/** Which fact of the banner grid a cell is. */
export type BannerFactId =
  | "since"
  | "failing"
  | "dependency"
  | "response"
  | "reach";

/**
 * One cell of the banner's two-column fact grid: a muted label over a line
 * made of an optional mono lead ("34 min"), an optional link ("INC-208") and
 * plain text.
 */
export interface BannerFact {
  id: BannerFactId;
  /** "Down for", "Failing", "Reason", "Incident", "Impact". */
  label: string;
  /** Mono, bold: the number the eye lands on ("34 min"). */
  lead?: string;
  /** App-relative link, rendered with `link.text` as its text. */
  link?: { text: string; href: string };
  /** The rest of the line ("since 13:48 in production"). */
  text: string;
}

/** What the banner reads of a triage issue. */
export type BannerIssue = Pick<
  TriageIssue,
  "title" | "status" | "causedBySystemId"
>;

/** The banner's content, or null when the system needs no banner. */
export interface OutageBannerModel {
  status: StatusKind;
  /** Facts in grid order; a fact with nothing to say is omitted. */
  facts: BannerFact[];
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

function sinceFact({
  status,
  situation,
  now,
  formatTime,
}: {
  status: StatusKind;
  situation: SystemSituation | undefined;
  now: Date;
  formatTime: (date: Date) => string;
}): BannerFact | null {
  if (status === "maintenance") {
    const window = situation?.response.maintenances.find(
      (maintenance) => maintenance.startsAt.getTime() <= now.getTime(),
    );
    if (!window) return { id: "since", label: "In maintenance", text: "" };
    const until = window.endsAt ? `until ${formatTime(window.endsAt)} · ` : "";
    return {
      id: "since",
      label: "In maintenance",
      text: `${until}${window.title}`,
    };
  }
  const word = status === "down" ? "Down" : "Degraded";
  const since = situation?.since;
  if (!since) return null;
  const environment = situation.environments.find(
    (env) => env.environmentId === situation.sinceEnvironmentId,
  );
  const where = environment ? ` in ${environment.name}` : "";
  return {
    id: "since",
    label: `${word} for`,
    lead: outageDuration(now.getTime() - since.getTime()),
    text: `since ${formatTime(since)}${where}`,
  };
}

/**
 * What is wrong first. "Failing" is the word for a check that fails now. An
 * SLO or an unusual value is not failing, it is the reason the system is
 * Degraded: an SLO says its whole sentence itself.
 */
function failingFact(situation: SystemSituation | undefined): BannerFact | null {
  const worst = situation?.failing[0];
  if (!worst) return null;
  const isCheck = worst.kind === "check";
  const parts: string[] = [];
  const locations = worst.locations;
  if (worst.kind !== "slo" || !worst.lastResult) {
    parts.push(
      locations && locations.total > 0
        ? `${worst.name} from ${locations.failing} of ${plural(locations.total, "location", "locations")}`
        : worst.name,
    );
  }
  if (worst.lastResult) {
    // "Response time is unusual: 720 ms, usually about 300 ms".
    if (isCheck || worst.kind === "slo") parts.push(worst.lastResult);
    else parts[0] = `${worst.name}: ${worst.lastResult}`;
  }
  const more = (situation?.failing.length ?? 0) - 1;
  if (more > 0) {
    const allChecks = situation?.failing.every((item) => item.kind === "check");
    parts.push(allChecks ? `${more} more failing` : plural(more, "more problem", "more problems"));
  }
  return { id: "failing", label: isCheck ? "Failing" : "Reason", text: parts.join(" · ") };
}

/**
 * Which dependency took the system down ("payments-service is down"). Without it
 * a system with no failing check of its own is red for no stated reason.
 */
function dependencyFact(
  issues: readonly BannerIssue[],
): BannerFact | null {
  const [worst, ...more] = issues
    .flatMap((issue) =>
      issue.causedBySystemId && issue.status
        ? [{ title: issue.title, status: issue.status }]
        : [],
    )
    .toSorted((a, b) => compareStatusWorstFirst({ a: a.status, b: b.status }));
  if (!worst) return null;
  return {
    id: "dependency",
    label: "Reason",
    text: [
      worst.title,
      ...(more.length > 0
        ? [plural(more.length, "more dependency", "more dependencies")]
        : []),
    ].join(" · "),
  };
}

function responseFact({
  situation,
  now,
}: {
  situation: SystemSituation | undefined;
  now: Date;
}): BannerFact | null {
  const incidents = situation?.response.incidents ?? [];
  const incident =
    incidents.find((candidate) => candidate.forcesStatus) ?? incidents[0];
  if (!incident) return null;
  const updated = incident.lastUpdateAt
    ? ` · updated ${formatRelativeTime(incident.lastUpdateAt, { now })}`
    : "";
  const more = incidents.length > 1 ? ` · ${incidents.length - 1} more open` : "";
  return {
    id: "response",
    label: "Incident",
    link: { text: incident.reference, href: incident.href },
    text: `${incident.title} (${incident.statusLabel ?? sentenceCase(incident.status)})${updated}${more}`,
  };
}

function reachFact(situation: SystemSituation | undefined): BannerFact | null {
  if (!situation) return null;
  const { downstream, hiddenDownstreamCount, statusPageComponents } =
    situation.reach;
  const systems = downstream.length + hiddenDownstreamCount;
  const parts: string[] = [];
  if (systems > 0) {
    parts.push(
      `${plural(systems, "system depends", "systems depend")} on it`,
    );
  }
  if (statusPageComponents.length > 0) {
    parts.push(
      `shown on ${plural(statusPageComponents.length, "status page", "status pages")}`,
    );
  }
  return parts.length > 0
    ? { id: "reach", label: "Impact", text: parts.join(" · ") }
    : null;
}

const defaultFormatTime = (date: Date) => formatClockTime({ value: date });

/**
 * Build the outage banner: shown for down, degraded and maintenance only.
 * Every fact comes from ONE situation read; the status itself from triage.
 */
export function buildOutageBanner({
  status,
  situation,
  issues = [],
  now,
  formatTime = defaultFormatTime,
}: {
  status: StatusKind | undefined;
  situation: SystemSituation | undefined;
  /** The system's open issues from triage; none while triage has not answered. */
  issues?: readonly BannerIssue[];
  now: Date;
  formatTime?: (date: Date) => string;
}): OutageBannerModel | null {
  if (!status || !BANNER_STATUSES.has(status)) return null;
  const inMaintenance = status === "maintenance";
  const facts = [
    sinceFact({ status, situation, now, formatTime }),
    inMaintenance ? null : failingFact(situation),
    inMaintenance ? null : dependencyFact(issues),
    responseFact({ situation, now }),
    inMaintenance ? null : reachFact(situation),
  ].filter((fact): fact is BannerFact => fact !== null);
  return { status, facts };
}

/**
 * One fact as a plain line for compact surfaces (the preview drawer):
 * "Down for: 34m · since 13:48 in production", "Response: INC-208 investigating".
 */
export function bannerFactLine({ fact }: { fact: BannerFact }): string {
  const lead = fact.lead ? `${fact.lead} · ` : "";
  const link = fact.link ? `${fact.link.text} ` : "";
  const body = `${lead}${link}${fact.text}`.trim();
  return body ? `${fact.label}: ${body}` : fact.label;
}

/**
 * The banner's facts with the link of any fact that points where the banner's
 * ONE filled button already goes dropped to plain text (`INC-1 ...` stays as a
 * reference, "Open INC-1" is the single link), so no two controls in the
 * banner share a destination.
 */
export function dedupeBannerLinks({
  facts,
  primaryHref,
}: {
  facts: readonly BannerFact[];
  primaryHref: string | undefined;
}): BannerFact[] {
  return facts.map((fact) => {
    if (!fact.link || fact.link.href !== primaryHref) return fact;
    const { link, ...rest } = fact;
    return { ...rest, text: `${link.text} ${fact.text}`.trim() };
  });
}
