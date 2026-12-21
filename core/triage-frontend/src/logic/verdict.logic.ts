import { STATUS_WORD, countLabel } from "@checkstack/common";
import {
  TRIAGE_TONE_BUCKETS,
  countGroupsByTone,
  type GetIssuesOutput,
} from "@checkstack/triage-common";
import { sourceTitles } from "./source-labels.logic";

/**
 * Pure model of Home's verdict bar (A): the counts, the plain-language
 * coverage notes, the headline and the "Updated Ns ago" text. The words are
 * exactly Down / Degraded / Watch / Up (the Porcelain vocabulary) everywhere.
 */

/** The four verdict words, from the one glossary. */
export const VERDICT_WORDS = {
  down: TRIAGE_TONE_BUCKETS.error.label,
  degraded: TRIAGE_TONE_BUCKETS.warn.label,
  watch: TRIAGE_TONE_BUCKETS.info.label,
  up: STATUS_WORD.up,
} as const;

export interface VerdictCounts {
  down: number;
  degraded: number;
  watch: number;
  /** Systems with no problem; null when the size of the scope is unknown. */
  up: number | null;
  /**
   * Systems with no problem whose status nothing measures (no health check):
   * "No data", never counted in `up`. Null when unknown.
   */
  noData: number | null;
  /** Listed systems somebody acknowledged. */
  acknowledged: number;
}

/** The counts of one `getIssues` answer; each system counted once, by its worst state. */
export function verdictCounts({
  data,
}: {
  data: Pick<GetIssuesOutput, "groups" | "healthy">;
}): VerdictCounts {
  const tones = countGroupsByTone({ groups: data.groups });
  return {
    down: tones.error,
    degraded: tones.warn,
    watch: tones.info,
    up: data.healthy.count,
    noData: data.healthy.noData,
    acknowledged: data.groups.filter((group) => group.acknowledgement).length,
  };
}

/** Is Home "red": any Down or Degraded group is listed. */
export function isRed({ counts }: { counts: VerdictCounts }): boolean {
  return counts.down > 0 || counts.degraded > 0;
}

/** One thing Home could not check, said in plain language. */
export interface CoverageNote {
  kind: "hidden" | "failed";
  /** "Anomalies are hidden by your role" / "Traces couldn't be checked". */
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
      text: `${titles} couldn't be checked`,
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
  /** A sentence that stands for the counts, or null when the counts speak. */
  text: string | null;
}

/**
 * The verdict's tone and headline.
 *
 * - Down or Degraded systems: red, the counts speak.
 * - Only Watch: amber.
 * - Nothing listed and every source answered: green "All 12 systems you can
 *   see are up" (neutral "No problems found" when the scope size is unknown or
 *   empty).
 * - Nothing listed but coverage is incomplete: NEVER green. Amber, and the
 *   headline says only what could be checked.
 */
export function verdictHeadline({
  data,
}: {
  data: Pick<
    GetIssuesOutput,
    "groups" | "healthy" | "inaccessibleSources" | "failedSources"
  >;
}): VerdictHeadline {
  const counts = verdictCounts({ data });
  if (isRed({ counts })) return { tone: "red", text: null };
  if (data.groups.length > 0) return { tone: "amber", text: null };
  if (!isCoverageComplete({ data })) {
    return {
      tone: "amber",
      text: "No problems found in what could be checked",
    };
  }
  const up = data.healthy.count;
  if (up === null || up === 0) {
    return { tone: "neutral", text: "No problems found" };
  }
  const noData = data.healthy.noData ?? 0;
  if (noData > 0) {
    // Systems without data are not up: the all-clear says what was measured.
    return {
      tone: "green",
      text: `No problems found, ${up.toLocaleString("en-US")} up and ${noData.toLocaleString("en-US")} without data`,
    };
  }
  return {
    tone: "green",
    text:
      up === 1
        ? "The 1 system you can see is up"
        : `All ${up.toLocaleString("en-US")} systems you can see are up`,
  };
}

/** "Updated 8s ago" from the answer's `generatedAt`; "Updated just now" under 5 s. */
export function updatedAgoText({
  generatedAt,
  now,
}: {
  generatedAt: string;
  now: Date;
}): string {
  const generated = Date.parse(generatedAt);
  if (Number.isNaN(generated)) return "";
  const seconds = Math.max(0, Math.floor((now.getTime() - generated) / 1000));
  if (seconds < 5) return "Updated just now";
  if (seconds < 60) return `Updated ${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Updated ${minutes}m ago`;
  return `Updated ${Math.floor(minutes / 60)}h ago`;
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
  const count = systemCount === null ? "" : ` (${systemCount.toLocaleString("en-US")})`;
  const subject = `${summary}${count}`;
  return environmentName ? `${subject} · ${environmentName}` : subject;
}

const noun = (count: number) => (count === 1 ? "system" : "systems");

/** "2 more Down systems outside My teams": the hint under the table, or null. */
export function outsideScopeHint({
  outsideScope,
  scopeLabel,
}: {
  outsideScope: { down: number; degraded: number } | null | undefined;
  scopeLabel: string;
}): string | null {
  if (!outsideScope) return null;
  const parts: string[] = [];
  const { down, degraded } = outsideScope;
  if (down > 0) {
    parts.push(`${down} more ${down === 1 ? "system is" : "systems are"} down`);
  }
  if (degraded > 0) {
    // "1 more system is down and 4 are degraded": the noun is said once.
    const lead =
      down > 0 ? "" : `more ${degraded === 1 ? "system" : "systems"} `;
    parts.push(
      `${degraded} ${lead}${degraded === 1 ? "is" : "are"} degraded`.replace("  ", " "),
    );
  }
  if (parts.length === 0) return null;
  return `${parts.join(" and ")} outside ${scopeLabel}`;
}

/** "3 systems have early signals" / "1 system has an early signal". */
export function earlySignalsText({ systemCount }: { systemCount: number }): string {
  return systemCount === 1
    ? "1 system has an early signal"
    : `${countLabel({ count: systemCount, singular: "system" })} have early signals`;
}
