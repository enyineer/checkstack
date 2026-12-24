import { formatNumber } from "@checkstack/ui";
import { STATUS_WORD, countLabel } from "@checkstack/common";
import {
  TRIAGE_TONES_WORST_FIRST,
  countTones,
  type GetIssuesOutput,
  type TriageTone,
} from "@checkstack/triage-common";
import type { AttentionRow, AttentionRows } from "./attention-rows.logic";
import { sourceTitles } from "./source-labels.logic";

/**
 * Pure model of Home's verdict bar (A): the headline, what lies outside the
 * scope and the plain-language coverage notes.
 */

/** The verdict words, from the one glossary. */
export const VERDICT_WORDS = {
  up: STATUS_WORD.up,
  noData: STATUS_WORD.nodata,
} as const;

/** Is Home "red": anything listed is Down or Degraded. */
export function isRed({
  rows,
}: {
  rows: Pick<AttentionRows, "open" | "handled">;
}): boolean {
  return [...rows.open, ...rows.handled].some((row) => row.tone !== "info");
}

/**
 * What needs attention in one sentence, worst first: "1 critical incident,
 * 2 systems down, 1 degraded". Null when nothing does; a zero is never said.
 */
export function attentionText({
  rows,
}: {
  rows: readonly AttentionRow[];
}): string | null {
  const parts: string[] = [];
  const incidents = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== "issue") continue;
    const kind = row.issue.kindLabel.toLowerCase();
    const label = row.issue.severityLabel
      ? `${row.issue.severityLabel.toLowerCase()} ${kind}`
      : kind;
    incidents.set(label, (incidents.get(label) ?? 0) + 1);
  }
  for (const [singular, count] of incidents) parts.push(countLabel({ count, singular }));
  const systems = countTones({
    tones: rows.filter((row) => row.kind === "system").map((row) => row.tone),
  });
  const words: [number, string][] = [
    [systems.error, "down"],
    [systems.warn, "degraded"],
    [systems.info, "to watch"],
  ];
  let named = false;
  for (const [count, word] of words) {
    if (count === 0) continue;
    // "2 systems down, 1 degraded": the noun is said once.
    parts.push(`${named ? formatNumber(count) : countLabel({ count, singular: "system" })} ${word}`);
    named = true;
  }
  return parts.length === 0 ? null : parts.join(", ");
}

/** One thing Home could not check, said in plain language. */
export interface CoverageNote {
  kind: "hidden" | "failed";
  /** "Anomalies are hidden by your role" / "Traces could not be checked". */
  text: string;
  /** What the reader can do about it: "ask an admin" (hidden) or a retry. */
  action: "ask-admin" | "retry";
}

/** "is" for one source title, "are" for several or a plural noun. */
function verb({ titles, count }: { titles: string; count: number }): "is" | "are" {
  return count > 1 || titles.toLowerCase().endsWith("s") ? "are" : "is";
}

/**
 * The coverage notes of an answer: sources the caller's role hides and
 * sources that failed. Never empty-looking: an answer with any note is
 * incomplete, so the verdict must not read as an all-clear.
 */
export function coverageNotes({
  data,
}: {
  data: Pick<
    GetIssuesOutput,
    "inaccessibleSources" | "failedSources" | "sourceLabels"
  >;
}): CoverageNote[] {
  const notes: CoverageNote[] = [];
  if (data.inaccessibleSources.length > 0) {
    const titles = sourceTitles({
      sourceIds: data.inaccessibleSources,
      labels: data.sourceLabels,
    });
    notes.push({
      kind: "hidden",
      text: `${titles} ${verb({ titles, count: data.inaccessibleSources.length })} hidden by your role`,
      action: "ask-admin",
    });
  }
  if (data.failedSources.length > 0) {
    const titles = sourceTitles({
      sourceIds: data.failedSources,
      labels: data.sourceLabels,
    });
    notes.push({
      kind: "failed",
      text: `${titles} could not be checked`,
      action: "retry",
    });
  }
  return notes;
}

/** True when every source answered (nothing hidden, nothing failed). */
export function isCoverageComplete({
  data,
}: {
  data: Pick<GetIssuesOutput, "inaccessibleSources" | "failedSources">;
}): boolean {
  return data.inaccessibleSources.length === 0 && data.failedSources.length === 0;
}

/** How the verdict bar is tinted. `green` is only ever a complete all-clear. */
export type VerdictTone = "red" | "amber" | "green" | "neutral";

export interface VerdictHeadline {
  tone: VerdictTone;
  /** The worst state the sentence speaks of, for the glyph before it; absent when it names none. */
  worst?: TriageTone;
  /** The verdict in words, or null when there is nothing to say yet. */
  text: string | null;
}

/**
 * The verdict's tone and headline.
 *
 * - Something needs attention: the sentence of {@link attentionText}, red when
 *   any of it is Down or Degraded, else amber.
 * - Everything listed is being handled: amber, and it says so.
 * - Nothing listed and every source answered: green "All 12 systems you can
 *   see are up" (neutral "No problems found" when the scope size is unknown,
 *   and NO headline at all when nothing is watched yet: never an all-clear).
 * - Nothing listed but coverage is incomplete: NEVER green. Amber, and the
 *   headline says only what could be checked.
 */
export function verdictHeadline({
  rows,
  data,
}: {
  rows: AttentionRows;
  data: Pick<
    GetIssuesOutput,
    "healthy" | "inaccessibleSources" | "failedSources"
  >;
}): VerdictHeadline {
  const inScope = rows.open.filter(
    (row) => row.kind === "system" || row.issue.inScope,
  );
  const attention = attentionText({ rows: inScope });
  if (attention !== null) {
    return {
      tone: inScope.some((row) => row.tone !== "info") ? "red" : "amber",
      worst: TRIAGE_TONES_WORST_FIRST.find((tone) => inScope.some((row) => row.tone === tone)),
      text: attention,
    };
  }
  const handledInScope = rows.handled.some(
    (row) => row.kind === "system" || row.issue.inScope,
  );
  if (handledInScope) {
    return { tone: "amber", text: "Everything here is already being handled" };
  }
  if (!isCoverageComplete({ data })) {
    return {
      tone: "amber",
      text: "No problems found in what could be checked",
    };
  }
  const up = data.healthy.count;
  const noData = data.healthy.noData ?? 0;
  // Nothing watched at all is not an all-clear: no "No problems found" claim
  // (the empty-scope row says what to do first).
  if (up === 0 && noData === 0) return { tone: "neutral", text: null };
  if (up === null) return { tone: "neutral", text: "No problems found" };
  if (up === 0) {
    // Systems exist but nothing measures them: say so instead of a green word.
    return {
      tone: "neutral",
      text: `${formatNumber(noData)} ${noData === 1 ? "system has" : "systems have"} no data yet`,
    };
  }
  if (noData > 0) {
    // Systems without data are not up: the all-clear says what was measured.
    return {
      tone: "green",
      text: `No problems found, ${formatNumber(up)} up and ${formatNumber(noData)} without data`,
    };
  }
  return {
    tone: "green",
    text:
      up === 1
        ? "The 1 system you can see is up"
        : `All ${countLabel({ count: up, singular: "system" })} you can see are up`,
  };
}

/** What the scope sentence needs; each part may be unknown. */
export interface ScopeSentenceInput {
  /** The scope's own words (`getIssues.scopeInfo`): "Showing your starred systems". */
  summary: string;
  /** Systems in scope (listed + up); null when unknown. */
  systemCount: number | null;
  /** The top bar's environment name; undefined = every environment. */
  environmentName: string | undefined;
}

/**
 * "Showing systems owned by your teams (14) · Production": the scope
 * provider's own summary, then the count and the environment (both left out
 * when unknown / not narrowed).
 */
export function scopeSentence({
  summary,
  systemCount,
  environmentName,
}: ScopeSentenceInput): string {
  const count = systemCount === null ? "" : ` (${formatNumber(systemCount)})`;
  const subject = `${summary}${count}`;
  return environmentName ? `${subject} · ${environmentName}` : subject;
}


/**
 * "1 more outside My teams": incidents and systems with a problem that the
 * chosen scope leaves out, or null when there are none.
 */
export function outsideScopeText({
  rows,
  outsideScope,
  scopeLabel,
  hasInScope,
}: {
  rows: AttentionRows;
  outsideScope: GetIssuesOutput["outsideScope"];
  scopeLabel: string;
  /** The headline already names problems in scope: then these are "more". */
  hasInScope: boolean;
}): string | null {
  const incidents = [...rows.open, ...rows.handled].filter(
    (row) => row.kind === "issue" && !row.issue.inScope,
  ).length;
  const count =
    incidents + (outsideScope?.down ?? 0) + (outsideScope?.degraded ?? 0);
  if (count === 0) return null;
  const subject = hasInScope
    ? `${formatNumber(count)} more`
    : countLabel({ count, singular: "problem" });
  return `${subject} outside ${scopeLabel}`;
}

/** "3 systems have possible anomalies" / "1 system has a possible anomaly". */
export function earlySignalsText({ systemCount }: { systemCount: number }): string {
  return systemCount === 1
    ? "1 system has a possible anomaly"
    : `${countLabel({ count: systemCount, singular: "system" })} have possible anomalies`;
}
