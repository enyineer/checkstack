import { NO_VALUE } from "@checkstack/ui";
import {
  problemOpenedVerb,
  problemSeverityLabel,
  ProblemSeveritySchema,
  type ProblemEventType,
  type ProblemSummary,
} from "@checkstack/problems-common";

// Shared with every frontend that lists problems.
export {
  problemOpenedVerb,
  problemSeverityLabel,
  problemSeverityStatus,
  problemStateLabel,
  problemStateStatus,
} from "@checkstack/problems-common";

/** Every kind shares these words, so none says "failed", "passed" or "healthy". */
const EVENT_LABELS: Record<ProblemEventType, string> = {
  opened: "Opened",
  failing: "Came back",
  recovering: "Recovering",
  relapsed: "Came back",
  reopened: "Came back",
  escalated: "Got worse",
  deescalated: "Got better",
  closed: "Closed",
  muted: "Notifications muted",
  unmuted: "Notifications resumed",
  linked: "Linked",
  unlinked: "Unlinked",
  responder: "Responder",
};

/**
 * The responder line of the status card: "Ada is handling it", "You are
 * handling it" (the viewer), or "Nobody is handling it yet". A CLOSED problem
 * is past tense ("Handled by Ada", "Nobody took it"): there is nothing left to
 * handle.
 */
export function problemResponderLine({
  responderUserId,
  responderName,
  viewerId,
  closed = false,
}: {
  responderUserId?: string | null;
  responderName?: string | null;
  viewerId?: string;
  closed?: boolean;
}): string {
  if (!responderUserId) return closed ? "Nobody took it" : "Nobody is handling it yet";
  if (viewerId !== undefined && viewerId === responderUserId) {
    return closed ? "Handled by you" : "You are handling it";
  }
  if (closed) return responderName ? `Handled by ${responderName}` : "Handled by someone";
  return responderName ? `${responderName} is handling it` : "Someone is handling it";
}

/**
 * The timeline label of an event. The "opened" event of a backfilled problem
 * (the condition already existed when Checkstack first saw it) reads "First
 * seen": it is not when the trouble started.
 */
export function problemEventLabel({
  type,
  backfilled = false,
}: {
  type: ProblemEventType;
  backfilled?: boolean;
}): string {
  if (type === "opened" && backfilled) return "First seen";
  return EVENT_LABELS[type];
}

/**
 * What one timeline entry says: its label and, only when it adds something, a
 * note. Entries written by an older release keep their old text in the
 * database ("Responder: Ada", "Linked: Linked: ...", "warning -> critical"),
 * so they are read here and said like the new ones.
 */
export function problemEventText({
  event,
  backfilled,
  title,
}: {
  event: { type: ProblemEventType; note: string | null };
  backfilled?: boolean;
  title: string;
}): { label: string; note?: string } {
  const label = problemEventLabel({ type: event.type, backfilled });
  const note = event.note?.trim() ?? "";
  if (event.type === "responder") {
    if (note === "" || note === "Responder cleared") return { label: "Nobody is handling it" };
    const name = /^Responder: (.+)$/.exec(note)?.[1];
    return { label: name ? `${name} is handling it` : note };
  }
  if (event.type === "escalated" || event.type === "deescalated") {
    return severityChangeText({ label, note });
  }
  const said = note.replace(/^(?:Linked: )+/, "");
  // The opening repeats the title of the page, the closing its own label.
  const adds = said !== "" && said !== title && said !== label && said !== "Recovered";
  return adds ? { label, note: said } : { label };
}

/** "Got worse" with "From Warning to Critical", when the reader sees two different words. */
function severityChangeText({ label, note }: { label: string; note: string }): {
  label: string;
  note?: string;
} {
  const match = /^(?:From )?(\w+) (?:->|to) (\w+)$/.exec(note);
  const from = ProblemSeveritySchema.safeParse(match?.[1]);
  const to = ProblemSeveritySchema.safeParse(match?.[2]);
  if (!from.success || !to.success) return note === "" ? { label } : { label, note };
  const before = problemSeverityLabel({ severity: from.data });
  const after = problemSeverityLabel({ severity: to.data });
  return before === after ? { label } : { label, note: `From ${before} to ${after}` };
}

/** How every surface words a problem's `openedAt`. */
export interface ProblemOpenedWording {
  /** Inline, lowercase: "opened 5 min ago" / "first seen 5 min ago". */
  verb: "opened" | "first seen";
  /** The duration row: a backfilled problem lasted at least that long. */
  durationLabel: "Duration" | "Duration (at least)";
  /** The heading of the evidence frozen at open. */
  evidenceAtOpenTitle: "When it opened" | "When first seen";
}

/**
 * A backfilled problem's `openedAt` is the FIRST OBSERVATION of a condition
 * that already existed (e.g. a check that was failing before the upgrade), so
 * calling it "opened" would claim a start time nobody knows. Absent (older
 * payloads) means not backfilled.
 */
export function problemOpenedWording({
  problem,
}: {
  problem: Pick<ProblemSummary, "backfilled">;
}): ProblemOpenedWording {
  const verb = problemOpenedVerb({ problem });
  return verb === "first seen"
    ? { verb, durationLabel: "Duration (at least)", evidenceAtOpenTitle: "When first seen" }
    : { verb, durationLabel: "Duration", evidenceAtOpenTitle: "When it opened" };
}

/** "3 times" / "once". */
function times(n: number): string {
  return n === 1 ? "once" : `${n} times`;
}

/** One plain sentence about where the problem is in its lifecycle. */
export function problemLifecycleLine({
  problem,
  formatTime,
}: {
  problem: Pick<ProblemSummary, "state" | "closeAt" | "flapCount" | "closedAt">;
  formatTime: (value: Date) => string;
}): string {
  switch (problem.state) {
    case "open": {
      return "Still open.";
    }
    case "recovering": {
      return problem.closeAt
        ? `Recovering. Closes at ${formatTime(problem.closeAt)} unless it comes back.`
        : "Recovering. Closes soon unless it comes back.";
    }
    case "flapping": {
      const close = problem.closeAt ? ` Closes at ${formatTime(problem.closeAt)} if it does not.` : "";
      return `It keeps coming back (${times(problem.flapCount)} so far).${close}`;
    }
    case "closed": {
      const flaps = problem.flapCount > 0 ? ` It came back ${times(problem.flapCount)} before that.` : "";
      return problem.closedAt ? `Closed at ${formatTime(problem.closedAt)}.${flaps}` : `Closed.${flaps}`;
    }
  }
}

/**
 * The "Recovery time" row. A recovery time of 0 (an automation or a scan
 * closes it explicitly) has no wait, so "Closes 0s after it recovered"
 * would be nonsense.
 */
export function problemRecoveryLine({
  recoveryMs,
  formatDuration,
}: {
  recoveryMs: number;
  formatDuration: (ms: number) => string;
}): string {
  return recoveryMs <= 0
    ? "Closes as soon as it is reported fixed"
    : `Closes ${formatDuration(recoveryMs)} after it recovered, unless it comes back`;
}

/**
 * The "On and off" row. Only a problem that is still active can still close
 * "after N without coming back"; on a closed one that future tense is wrong.
 */
export function problemFlappingLine({
  problem,
  stableMs,
  formatTime,
  formatDuration,
}: {
  problem: Pick<ProblemSummary, "state" | "flapCount" | "flapStartedAt">;
  stableMs: number;
  formatTime: (value: Date) => string;
  formatDuration: (ms: number) => string;
}): string {
  const since = problem.flapStartedAt ? ` since ${formatTime(problem.flapStartedAt)}` : "";
  const cameBack = `Came back ${times(problem.flapCount)}${since}.`;
  if (problem.state === "closed") return cameBack;
  return `${cameBack} It closes after ${formatDuration(stableMs)} without coming back. Nobody is notified about each return.`;
}

/** Evidence as label/value rows for kinds without their own renderer. */
export function flattenEvidence({
  evidence,
  maxRows = 50,
}: {
  evidence: Record<string, unknown> | null;
  maxRows?: number;
}): Array<{ key: string; value: string }> {
  if (!evidence) return [];
  const rows: Array<{ key: string; value: string }> = [];
  const walk = (value: unknown, path: string) => {
    if (rows.length >= maxRows) return;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value)) {
        walk(inner, path ? `${path}.${key}` : key);
      }
      return;
    }
    rows.push({ key: path, value: formatScalar({ value }) });
  };
  walk(evidence, "");
  return rows;
}

function formatScalar({ value }: { value: unknown }): string {
  if (value === null || value === undefined) return NO_VALUE;
  if (Array.isArray(value)) {
    return value.length === 0 ? NO_VALUE : value.map((item) => formatScalar({ value: item })).join(", ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** The duration of a problem so far, or until it closed. */
export function problemDurationMs({
  problem,
  now,
}: {
  problem: Pick<ProblemSummary, "openedAt" | "closedAt">;
  now: Date;
}): number {
  return Math.max(0, (problem.closedAt ?? now).getTime() - problem.openedAt.getTime());
}

/**
 * The facts on a problem's meta line, in order: kind, severity, when it
 * opened, and the length ONLY once it is closed ("lasted 3h 29m"); an open
 * problem shows its age, never the age and a duration side by side.
 */
export function problemMetaFacts({
  problem,
  duration,
  openedAgo,
}: {
  problem: Pick<ProblemSummary, "kindLabel" | "severity" | "backfilled" | "state" | "occurrence">;
  /** Compact length of the problem ("3h 29m"). */
  duration: string;
  /** Relative age of `openedAt` ("about 4 hours ago"). */
  openedAgo: string;
}): string[] {
  const facts = [
    problem.kindLabel,
    problemSeverityLabel({ severity: problem.severity }),
    problem.state === "closed" ? `lasted ${duration}` : `${problemOpenedWording({ problem }).verb} ${openedAgo}`,
  ];
  if (problem.occurrence > 1) facts.push(`occurrence ${problem.occurrence}`);
  return facts;
}

const normalizeSentence = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * PURE: whether a row's headline only repeats its title. Many problem kinds
 * word the headline like the title; showing both reads as a stutter, so the
 * row shows the headline only when it adds something.
 */
export function isHeadlineRedundant({
  title,
  headline,
}: {
  title: string;
  headline: string;
}): boolean {
  const h = normalizeSentence(headline);
  return h.length === 0 || h === normalizeSentence(title);
}
