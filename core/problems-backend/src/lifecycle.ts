import {
  compareSeverity,
  deriveProblemWindows,
  diffStories,
  type ProblemClear,
  type ProblemEventType,
  type ProblemMessage,
  type ProblemSeverity,
  type ProblemState,
  type ProblemStory,
} from "@checkstack/problems-common";
import { countLabel } from "@checkstack/common";
import type { ProblemEventRef } from "./schema";

/**
 * The problem lifecycle as a PURE state machine. The store loads the current
 * row (under a per-key advisory lock), asks this module what to do, and writes
 * the result (row, timeline events, outbox messages) in ONE transaction.
 *
 * Three rules (resolution-3 section 1):
 * 1. Start: the first bad report opens the problem.
 * 2. Recovery time R: it closes after it stayed healthy for R. Failing again
 *    inside R continues the same problem and nobody is notified.
 * 3. Flapping: a bad report within W = max(1 h, 4 R) after close reopens the
 *    same problem as `flapping`: one "flapping" message, then silence until it
 *    stayed healthy for S = max(30 min, 3 R), then one "recovered".
 *
 * A problem closed because nothing watches it anymore did not recover, so rule
 * 3 does not apply to it: the next bad report opens a new problem.
 *
 * Mutes ("you hear the end of what you heard the start of"):
 * - opening (or reopening) while muted: silent for the problem's whole life;
 * - an escalation while muted is held back: it is sent when the mute ends, if
 *   the problem is still worse than what people last heard;
 * - "recovered" is sent exactly when the opening was sent;
 * - the mute ending while it is still open sends one "still-open".
 */

export interface MuteRef {
  kind: string;
  id: string;
  /**
   * How the timeline names the mute, e.g. `the maintenance window "DB upgrade"`.
   * Display only, never compared.
   */
  label?: string;
}

/** What follows "silenced" on the timeline entry of a problem that opened during a mute. */
export const SILENCED_SUFFIX =
  "; nothing is sent for this problem until that ends";

/**
 * The timeline note of a mute as one reader sees it: the stored text says only
 * "silenced", and `label` (what the reader may know about the mute) completes it.
 */
export function mutedNote({ note, label }: { note: string; label: string | null }): string {
  return label ? note.replace("silenced", () => `silenced by ${label}`) : note;
}

function muteEventRef({ mute }: { mute: MuteRef }): ProblemEventRef {
  return { type: "mute", muteKind: mute.kind, muteId: mute.id, label: mute.label ?? null };
}

/**
 * The display label of a mute from its source's noun and the mute object's
 * own label: `the maintenance window "DB upgrade"`, `"DB upgrade"`,
 * `a maintenance window`, or undefined when neither is known.
 */
export function muteLabel({ noun, label }: { noun?: string; label?: string }): string | undefined {
  if (noun && label) return `the ${noun} "${label}"`;
  if (label) return `"${label}"`;
  if (noun) return `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;
  return undefined;
}

/** The lifecycle-relevant columns of a problem row. */
export interface ProblemRecord {
  id: string;
  state: ProblemState;
  severity: ProblemSeverity;
  title: string;
  summary: string | null;
  openedAt: Date;
  /** `openedAt` is when it was first seen; the condition started earlier, at an unknown time. */
  backfilled: boolean;
  lastBadAt: Date;
  recoveringSince: Date | null;
  closeAt: Date | null;
  closedAt: Date | null;
  flapCount: number;
  flapStartedAt: Date | null;
  occurrence: number;
  recoveryMs: number;
  flapLookbackMs: number | null;
  observedAt: Date;
  mutedBy: MuteRef | null;
  openNotified: boolean;
  /** The severity people last heard of, while a mute holds back a rise. */
  announcedSeverity: ProblemSeverity | null;
  seq: number;
  evidenceAtOpen: Record<string, unknown>;
  evidenceAtClose: Record<string, unknown> | null;
  evidenceLatest: Record<string, unknown>;
  /** Schema version of the three evidence blobs. */
  evidenceVersion: number;
  /** The story frozen at open, the newest one, and the one at close (null: none was ever sent). */
  storyAtOpen: ProblemStory | null;
  storyLatest: ProblemStory | null;
  storyAtClose: ProblemStory | null;
}

interface LifecycleReportBase {
  title: string;
  summary: string | null;
  evidence: Record<string, unknown>;
  /** The evidence schema version `evidence` is at (default 1). */
  evidenceVersion?: number;
  /**
   * The kind's story for this observation (already validated). A report
   * without one keeps the story the problem already has.
   */
  story?: ProblemStory;
  observedAt: Date;
  /** R for this source (kind default or the source's override), already clamped. */
  recoveryMs: number;
  /** A fixed flap lookback (kind or source); undefined = derived from R. */
  flapLookbackMs: number | undefined;
  /**
   * The source knows the condition was already present before this
   * observation (it predates problem tracking). A problem this report OPENS is
   * marked backfilled; reports to an existing problem never change the mark.
   */
  alreadyOngoing?: boolean;
}

/** The trouble is present, and how bad it is. */
export interface LifecycleBadReport extends LifecycleReportBase {
  condition: "bad";
  severity: ProblemSeverity;
}

/** The trouble is gone; the problem keeps the severity of its last bad report. */
export interface LifecycleClearReport extends LifecycleReportBase {
  condition: "clear";
}

export type LifecycleReport = LifecycleBadReport | LifecycleClearReport;

export interface TimelineEvent {
  seq: number;
  at: Date;
  type: ProblemEventType;
  severity: ProblemSeverity | null;
  note: string | null;
  ref?: ProblemEventRef;
}

export interface OutboxMessage {
  /** The seq of the event that caused it (unique per problem). */
  seq: number;
  message: ProblemMessage;
}

export type LifecycleDecision =
  | { action: "ignore"; reason: string }
  | {
      action: "create";
      record: Omit<ProblemRecord, "id">;
      events: TimelineEvent[];
      messages: OutboxMessage[];
    }
  | {
      action: "update";
      record: ProblemRecord;
      events: TimelineEvent[];
      messages: OutboxMessage[];
    };

interface Kind {
  clear: ProblemClear;
  notifyOnDeescalate: boolean;
}

/**
 * The stored lookback of a problem that was closed without a recovery: nothing
 * reopens it. Negative, because a source may fix any other value; readers of
 * the windows treat it like "no fixed lookback".
 */
const NEVER_REOPENS_MS = -1;

/** W and S of a problem, from its stored R and lookback. */
export function windowsOf({ record }: { record: Pick<ProblemRecord, "recoveryMs" | "flapLookbackMs"> }) {
  return deriveProblemWindows({
    recoveryMs: record.recoveryMs,
    flapLookbackMs: record.flapLookbackMs ?? undefined,
  });
}

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "less than a minute";
  if (m < 120) return `${m} min`;
  const h = Math.round(m / 60);
  return `${h} h`;
}

/** ", 3 times so far" from the second return on. */
function soFar({ flapCount }: { flapCount: number }): string {
  return flapCount > 1 ? `, ${flapCount} times so far` : "";
}

/** "came back 6 times in 2 h" for the recovered message and the timeline. */
export function flapSummary({
  record,
  until,
}: {
  record: Pick<ProblemRecord, "flapCount" | "flapStartedAt">;
  until: Date;
}): string | null {
  if (record.flapCount === 0 || !record.flapStartedAt) return null;
  const times = record.flapCount === 1 ? "once" : countLabel({ count: record.flapCount, singular: "time" });
  return `came back ${times} in ${minutes(until.getTime() - record.flapStartedAt.getTime())}`;
}

/**
 * `story` with the platform's `trend` (diffStories against the story at open).
 * The reporter never sets the trend; it is recomputed on every write so every
 * reader (notifications, AI tools, the page) gets it without diffing.
 */
export function withTrend({
  story,
  atOpen,
}: {
  story: ProblemStory | null;
  atOpen: ProblemStory | null;
}): ProblemStory | null {
  if (!story) return null;
  const { trend: _previous, ...rest } = story;
  const { trend } = diffStories({ atOpen, later: story });
  return { ...rest, ...(trend && { trend }) };
}

class Recorder {
  readonly events: TimelineEvent[] = [];
  readonly messages: OutboxMessage[] = [];
  constructor(private seq: number) {}
  event(args: Omit<TimelineEvent, "seq">): number {
    this.seq += 1;
    this.events.push({ seq: this.seq, ...args });
    return this.seq;
  }
  message(seq: number, message: ProblemMessage) {
    this.messages.push({ seq, message });
  }
  get lastSeq() {
    return this.seq;
  }
}

/**
 * Close a problem now-ish (at `at`), appending the close event and message.
 * `note` names why it closed when it did not recover.
 */
function closeRecord({
  record,
  at,
  rec,
  note,
}: {
  record: ProblemRecord;
  at: Date;
  rec: Recorder;
  note?: string;
}): ProblemRecord {
  const summary = flapSummary({ record, until: at });
  const seq = rec.event({
    at,
    type: "closed",
    severity: null,
    note: note ?? (summary ? `Recovered, ${summary}` : "Recovered"),
  });
  if (record.openNotified) rec.message(seq, "recovered");
  return {
    ...record,
    state: "closed",
    closedAt: at,
    closeAt: null,
    evidenceAtClose: record.evidenceLatest,
    storyAtClose: record.storyLatest,
    seq: rec.lastSeq,
  };
}

/**
 * Apply one report. `current` is the problem of this key that is not closed
 * (if any); `latest` is the newest problem of this key (closed or not), used
 * for the flap lookback and the stale check. `mutedNow` is the mute that
 * covers the problem right now (only asked for bad reports). `now` is the
 * clock of the platform.
 */
export function applyReport({
  current,
  latest,
  report,
  kind,
  mutedNow,
  now,
}: {
  current: ProblemRecord | null;
  latest: ProblemRecord | null;
  report: LifecycleReport;
  kind: Kind;
  mutedNow: MuteRef | null;
  now?: Date;
}): LifecycleDecision {
  const newest = current ?? latest;
  // An observation from the future (written by a source whose clock ran ahead)
  // says nothing about what is older than it.
  const newestIsReal =
    newest !== null && (now === undefined || newest.observedAt.getTime() <= now.getTime());
  if (newestIsReal && report.observedAt.getTime() < newest.observedAt.getTime()) {
    return { action: "ignore", reason: "stale report (an older observation than the last applied one)" };
  }
  if (current) return applyToActive({ current, report, kind, mutedNow });
  if (report.condition === "clear") {
    return { action: "ignore", reason: "clear with no open problem" };
  }
  if (latest?.closedAt && latest.flapLookbackMs === NEVER_REOPENS_MS) {
    // Seen before its source stopped watching: it says nothing about now.
    if (report.observedAt.getTime() < latest.closedAt.getTime()) {
      return { action: "ignore", reason: "observed before the problem was closed as no longer watched" };
    }
  } else if (latest?.closedAt) {
    const { flapLookbackMs } = windowsOf({ record: latest });
    const gap = report.observedAt.getTime() - latest.closedAt.getTime();
    if (gap <= flapLookbackMs) return reopenAsFlapping({ latest, report, kind, mutedNow, gap });
  }
  return createProblem({ latest, report, kind, mutedNow });
}

function createProblem({
  latest,
  report,
  kind,
  mutedNow,
}: {
  latest: ProblemRecord | null;
  report: LifecycleBadReport;
  kind: Kind;
  mutedNow: MuteRef | null;
}): LifecycleDecision {
  const rec = new Recorder(0);
  const at = report.observedAt;
  const opened = rec.event({
    at,
    type: "opened",
    severity: report.severity,
    note: report.title,
  });
  if (mutedNow) {
    rec.event({
      at,
      type: "muted",
      severity: null,
      note: `Opened while silenced${SILENCED_SUFFIX}`,
      ref: muteEventRef({ mute: mutedNow }),
    });
  } else {
    rec.message(opened, "opened");
  }
  const windows = deriveProblemWindows({
    recoveryMs: report.recoveryMs,
    flapLookbackMs: report.flapLookbackMs,
  });
  return {
    action: "create",
    record: {
      state: "open",
      severity: report.severity,
      title: report.title,
      summary: report.summary,
      openedAt: at,
      backfilled: report.alreadyOngoing === true,
      lastBadAt: at,
      recoveringSince: null,
      closeAt: kind.clear === "quiet" ? new Date(at.getTime() + windows.recoveryMs) : null,
      closedAt: null,
      flapCount: 0,
      flapStartedAt: null,
      occurrence: (latest?.occurrence ?? 0) + 1,
      recoveryMs: windows.recoveryMs,
      flapLookbackMs: report.flapLookbackMs ?? null,
      observedAt: at,
      mutedBy: mutedNow,
      openNotified: mutedNow === null,
      announcedSeverity: null,
      seq: rec.lastSeq,
      evidenceAtOpen: report.evidence,
      evidenceAtClose: null,
      evidenceLatest: report.evidence,
      evidenceVersion: report.evidenceVersion ?? 1,
      storyAtOpen: report.story ? withTrend({ story: report.story, atOpen: report.story }) : null,
      storyLatest: report.story ? withTrend({ story: report.story, atOpen: report.story }) : null,
      storyAtClose: null,
    },
    events: rec.events,
    messages: rec.messages,
  };
}

function reopenAsFlapping({
  latest,
  report,
  kind,
  mutedNow,
  gap,
}: {
  latest: ProblemRecord;
  report: LifecycleBadReport;
  kind: Kind;
  mutedNow: MuteRef | null;
  gap: number;
}): LifecycleDecision {
  const rec = new Recorder(latest.seq);
  const at = report.observedAt;
  const flapCount = latest.flapCount + 1;
  const seq = rec.event({
    at,
    type: "reopened",
    severity: report.severity,
    note: `${minutes(gap)} after it recovered${soFar({ flapCount })}`,
  });
  if (mutedNow) {
    rec.event({
      at,
      type: "muted",
      severity: null,
      note: "Reopened while silenced",
      ref: muteEventRef({ mute: mutedNow }),
    });
  } else {
    rec.message(seq, "flapping");
  }
  const recoveryMs = report.recoveryMs;
  const windows = deriveProblemWindows({ recoveryMs, flapLookbackMs: report.flapLookbackMs });
  return {
    action: "update",
    record: {
      ...latest,
      state: "flapping",
      severity: report.severity,
      title: report.title,
      summary: report.summary,
      lastBadAt: at,
      recoveringSince: null,
      closeAt: kind.clear === "quiet" ? new Date(at.getTime() + windows.stableMs) : null,
      closedAt: null,
      flapCount,
      flapStartedAt: latest.flapStartedAt ?? at,
      recoveryMs: windows.recoveryMs,
      flapLookbackMs: report.flapLookbackMs ?? latest.flapLookbackMs,
      observedAt: at,
      mutedBy: mutedNow,
      openNotified: mutedNow === null,
      announcedSeverity: null,
      seq: rec.lastSeq,
      evidenceAtClose: null,
      evidenceLatest: report.evidence,
      evidenceVersion: report.evidenceVersion ?? latest.evidenceVersion,
      storyAtOpen: latest.storyAtOpen ?? report.story ?? null,
      storyLatest: withTrend({
        story: report.story ?? latest.storyLatest,
        atOpen: latest.storyAtOpen ?? report.story ?? null,
      }),
      storyAtClose: null,
    },
    events: rec.events,
    messages: rec.messages,
  };
}

function applyToActive({
  current,
  report,
  kind,
  mutedNow,
}: {
  current: ProblemRecord;
  report: LifecycleReport;
  kind: Kind;
  mutedNow: MuteRef | null;
}): LifecycleDecision {
  const rec = new Recorder(current.seq);
  const at = report.observedAt;
  const windows = deriveProblemWindows({
    recoveryMs: report.recoveryMs,
    flapLookbackMs: report.flapLookbackMs ?? current.flapLookbackMs ?? undefined,
  });
  let next: ProblemRecord = {
    ...current,
    recoveryMs: windows.recoveryMs,
    flapLookbackMs: report.flapLookbackMs ?? current.flapLookbackMs,
    observedAt: at,
    evidenceLatest: report.evidence,
    evidenceVersion: report.evidenceVersion ?? current.evidenceVersion,
    // A problem opened by an older release has no story at open: the first
    // story it receives becomes the baseline.
    storyAtOpen: current.storyAtOpen ?? report.story ?? null,
    storyLatest: withTrend({
      story: report.story ?? current.storyLatest,
      atOpen: current.storyAtOpen ?? report.story ?? null,
    }),
  };

  if (report.condition === "clear") {
    if (current.recoveringSince !== null) {
      // Already recovering (or healthy while flapping): the clock keeps running.
      return { action: "update", record: { ...next, seq: rec.lastSeq }, events: [], messages: [] };
    }
    const flapping = current.state === "flapping";
    const holdMs = flapping ? windows.stableMs : windows.recoveryMs;
    rec.event({
      at,
      type: "recovering",
      severity: null,
      note: flapping
        ? `Closes after ${minutes(holdMs)} without coming back`
        : `Closes in ${minutes(holdMs)} unless it comes back`,
    });
    next = {
      ...next,
      state: flapping ? "flapping" : "recovering",
      recoveringSince: at,
      closeAt: new Date(at.getTime() + holdMs),
      seq: rec.lastSeq,
    };
    if (holdMs === 0) next = closeRecord({ record: next, at, rec });
    return { action: "update", record: next, events: rec.events, messages: rec.messages };
  }

  // A bad report on a problem that is not closed.
  const silenced = current.mutedBy !== null || mutedNow !== null;
  const gapSinceBad = at.getTime() - current.lastBadAt.getTime();
  if (current.state === "recovering") {
    rec.event({
      at,
      type: "relapsed",
      severity: report.severity,
      note: "While recovering, so the same problem goes on and nobody is notified",
    });
    next = { ...next, state: "open", recoveringSince: null, closeAt: null };
  } else if (current.state === "flapping") {
    const cameBack =
      current.recoveringSince !== null ||
      (kind.clear === "quiet" && gapSinceBad > windows.recoveryMs);
    if (cameBack) {
      const flapCount = current.flapCount + 1;
      rec.event({
        at,
        type: "failing",
        severity: report.severity,
        note: `Again${soFar({ flapCount })}`,
      });
      next = { ...next, flapCount, recoveringSince: null, closeAt: null };
    }
  }
  if (kind.clear === "quiet") {
    const holdMs = next.state === "flapping" ? windows.stableMs : windows.recoveryMs;
    next = { ...next, closeAt: new Date(at.getTime() + holdMs) };
  }

  const severityChange = compareSeverity({ a: report.severity, b: current.severity });
  if (severityChange !== 0) {
    const escalated = severityChange > 0;
    const seq = rec.event({
      at,
      type: escalated ? "escalated" : "deescalated",
      severity: report.severity,
      note: `From ${current.severity} to ${report.severity}`,
    });
    const wanted = escalated || kind.notifyOnDeescalate;
    if (wanted && !silenced && current.openNotified) {
      rec.message(seq, escalated ? "escalated" : "deescalated");
    } else if (escalated && mutedNow && current.mutedBy === null) {
      // People know the problem, but not that it got worse: the mute is noted
      // on the row, so its end tells them.
      rec.event({
        at,
        type: "muted",
        severity: null,
        note: "Got worse while silenced; it is sent when that ends, if it is still so",
        ref: muteEventRef({ mute: mutedNow }),
      });
      next = { ...next, mutedBy: mutedNow, announcedSeverity: current.severity };
    }
  }

  next = {
    ...next,
    severity: report.severity,
    title: report.title,
    summary: report.summary,
    lastBadAt: at,
    seq: rec.lastSeq,
  };
  return { action: "update", record: next, events: rec.events, messages: rec.messages };
}

/**
 * The timer: close a problem whose `closeAt` passed. Run by the per-problem
 * delayed job and by the sweep (missed timers); idempotent.
 */
export function applyTimer({
  current,
  now,
}: {
  current: ProblemRecord;
  now: Date;
}): LifecycleDecision {
  if (current.state === "closed" || current.closeAt === null) {
    return { action: "ignore", reason: "nothing scheduled" };
  }
  if (current.closeAt.getTime() > now.getTime()) {
    return { action: "ignore", reason: "not due yet" };
  }
  const rec = new Recorder(current.seq);
  const record = closeRecord({ record: current, at: current.closeAt, rec });
  return { action: "update", record, events: rec.events, messages: rec.messages };
}

/**
 * Close a problem whose source no longer watches it (a paused check): nothing
 * will report on it again, so it could never close by itself. Whoever heard it
 * open hears that it is over, like for a recovery. But nobody saw one, so the
 * next failure is a new problem and not a return of this one. `story` replaces
 * the last story when the closing state reads differently.
 */
export function applyClose({
  current,
  now,
  reason,
  story,
}: {
  current: ProblemRecord;
  now: Date;
  reason: string;
  story?: ProblemStory;
}): LifecycleDecision {
  if (current.state === "closed") return { action: "ignore", reason: "already closed" };
  const rec = new Recorder(current.seq);
  const record = closeRecord({
    record: {
      ...current,
      flapLookbackMs: NEVER_REOPENS_MS,
      ...(story ? { storyLatest: withTrend({ story, atOpen: current.storyAtOpen }) } : {}),
    },
    at: now,
    rec,
    note: reason,
  });
  return { action: "update", record, events: rec.events, messages: rec.messages };
}

/**
 * A mute that silenced the problem ended. `stillMuted` is another mute that
 * covers the problem now (then it stays silent under that one).
 */
export function applyUnmute({
  current,
  now,
  stillMuted,
}: {
  current: ProblemRecord;
  now: Date;
  stillMuted: MuteRef | null;
}): LifecycleDecision {
  if (current.state === "closed" || current.mutedBy === null) {
    return { action: "ignore", reason: "not muted" };
  }
  const rec = new Recorder(current.seq);
  if (stillMuted) {
    rec.event({
      at: now,
      type: "muted",
      severity: null,
      note: "Still silenced",
      ref: muteEventRef({ mute: stillMuted }),
    });
    return {
      action: "update",
      record: { ...current, mutedBy: stillMuted, seq: rec.lastSeq },
      events: rec.events,
      messages: [],
    };
  }
  const seq = rec.event({
    at: now,
    type: "unmuted",
    severity: null,
    note: "No longer silenced while still open",
  });
  if (!current.openNotified) {
    rec.message(seq, "still-open");
  } else if (
    current.announcedSeverity !== null &&
    compareSeverity({ a: current.severity, b: current.announcedSeverity }) > 0
  ) {
    rec.message(seq, "escalated");
  }
  return {
    action: "update",
    record: {
      ...current,
      mutedBy: null,
      openNotified: true,
      announcedSeverity: null,
      seq: rec.lastSeq,
    },
    events: rec.events,
    messages: rec.messages,
  };
}
