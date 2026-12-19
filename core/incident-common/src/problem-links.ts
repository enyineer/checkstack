import { resolveRoute } from "@checkstack/common";
import {
  defineProblemLinkType,
  type ProblemSeverity,
} from "@checkstack/problems-common";
import { incidentAccess, incidentResource } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { incidentRoutes } from "./routes";
import { formatIncidentReference } from "./reference";
import type { IncidentSeverity } from "./schemas";

/**
 * Incidents linked to problems (`incident.incident`). The gate is the
 * incident's own read access, so a problem page shows the link only to
 * callers who can read the incident, and an incident's linked problems are
 * listed only to callers who can read the incident AND each problem (its
 * kind's gate).
 */
export const incidentProblemLink = defineProblemLinkType({
  plugin: pluginMetadata,
  localId: "incident",
  label: "Incident",
  gate: {
    by: "resource",
    resourceType: incidentResource.type,
    rule: incidentAccess.incident.read,
  },
  href: (incidentId) => resolveRoute(incidentRoutes.routes.detail, { incidentId }),
});

/** Label stored with a link: "INC-12 Checkout degraded". */
export function incidentLinkLabel({
  number,
  title,
}: {
  number: number;
  title: string;
}): string {
  return `${formatIncidentReference({ number })} ${title}`;
}

/** How a problem's severity maps to an incident severity. */
export function incidentSeverityForProblem({
  severity,
}: {
  severity: ProblemSeverity;
}): IncidentSeverity {
  switch (severity) {
    case "critical": {
      return "critical";
    }
    case "error":
    case "warning": {
      return "major";
    }
    case "info": {
      return "minor";
    }
  }
}

/**
 * The draft of an incident opened from a problem. Everything in it is
 * PUBLIC-SAFE: the title names only the system ("Payments degraded"), never a
 * check, a metric or the problem's own title, because an incident's title and
 * description can reach a public status page. The problem's details go into an
 * internal update and an internal link that the backend adds itself.
 *
 * Without a system (a satellite, a queue) the title is the kind's label and
 * the responder picks the affected systems.
 */
export function incidentDraftFromProblem({
  problem,
  systemName,
}: {
  problem: {
    severity: ProblemSeverity;
    systemId: string | null;
    kindLabel: string;
  };
  systemName: string | undefined;
}): { title: string; severity: IncidentSeverity; systemIds: string[] } {
  const severity = incidentSeverityForProblem({ severity: problem.severity });
  const impact = problem.severity === "critical" ? "unavailable" : "degraded";
  const title =
    problem.systemId && systemName ? `${systemName} ${impact}` : problem.kindLabel;
  return {
    title,
    severity,
    systemIds: problem.systemId ? [problem.systemId] : [],
  };
}

/**
 * The text of the internal incident update that records which problems an
 * incident was opened from or linked to. Internal only: it names the problem
 * (and with it the failing checks) and links its permalink.
 */
export function problemLinkedUpdateText({
  problems,
  verb,
}: {
  problems: ReadonlyArray<{ title: string; href: string; kindLabel: string }>;
  verb: "opened" | "linked";
}): string {
  const lead =
    verb === "opened"
      ? "Opened from the problem(s) below (internal: not shown on status pages)."
      : "Linked problem(s) (internal: not shown on status pages).";
  return [lead, "", ...problems.map((p) => `- ${p.kindLabel}: [${p.title}](${p.href})`)].join(
    "\n",
  );
}

/** The internal timeline line for a lifecycle event of a linked problem. */
export function problemEventUpdateText({
  eventType,
  title,
  href,
  note,
}: {
  eventType: string;
  title: string;
  href: string;
  note: string | null;
}): string {
  const what = PROBLEM_EVENT_WORDS[eventType] ?? `Problem ${eventType}`;
  const detail = note && note !== title ? ` (${note})` : "";
  return `${what}: [${title}](${href})${detail}`;
}

const PROBLEM_EVENT_WORDS: Record<string, string> = {
  opened: "Problem opened",
  reopened: "Problem came back (flapping)",
  escalated: "Problem got worse",
  deescalated: "Problem got better",
  closed: "Problem recovered",
  unmuted: "Problem still open after the silence ended",
};
