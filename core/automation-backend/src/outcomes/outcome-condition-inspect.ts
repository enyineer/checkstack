/**
 * The sync half of an outcome condition: read its pre-resolved snapshot from
 * `scope.outcomes[<key>]` and decide `any` / `all`, honouring `for`.
 *
 * `evaluateCondition` returns only `passed` (and throws on `error`); the
 * explainer shows the rest. Both call this one function, so the run's verdict
 * and its explanation cannot drift.
 */
import type { TemplateContext } from "@checkstack/template-engine";
import {
  durationToMs,
  subjectFromScope,
  type IfNoSubject,
  type OutcomeCondition,
} from "@checkstack/automation-common";
import {
  MAX_LISTED_MEMBERS,
  OUTCOME_SCOPE_ROOT,
  outcomeConditionKey,
  type OutcomeConditionSnapshot,
} from "./outcome-conditions";

/** A member that keeps the condition from holding, and why. */
export interface OutcomeFailingMember {
  id: string;
  name?: string;
  /** The member's state as read (shortened JSON). */
  state?: string;
  reason: "not-holding" | "too-short" | "since-unknown";
  /** How long it has held, for `too-short`. */
  heldMs?: number;
}

/** What an outcome leaf read and decided. */
export interface OutcomeConditionInspection {
  /** `undefined` with `error`: the condition could not be evaluated. */
  passed: boolean | undefined;
  error?: string;
  match: "any" | "all";
  outcomeId: string;
  label: string;
  /** Members the verdict is over (readable instances with a state). */
  total: number;
  /** Members that hold now, ignoring `for`. */
  holdingCount: number;
  /** Members that satisfy the condition (hold, and for long enough). */
  satisfiedCount: number;
  /** Required `for` in ms, when set. */
  requiredMs?: number;
  /** Up to {@link MAX_LISTED_MEMBERS} members that do not satisfy it. */
  failing: OutcomeFailingMember[];
  /** All members that do not satisfy it (listed or not). */
  failingCount: number;
  snapshot?: OutcomeConditionSnapshot;
  /**
   * Set when the target is this run's system and the run is about no
   * system: the verdict came from `ifNoSubject`.
   */
  noSubject?: { ifNoSubject: IfNoSubject };
  /** `ifNoSubject: stop`: the run must stop (without error). */
  stop?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read the snapshot through plain property access (so a read-tracking scope
 * view records the entry the verdict used).
 */
function readSnapshot({
  context,
  key,
}: {
  context: TemplateContext;
  key: string;
}): OutcomeConditionSnapshot | undefined {
  const root = (context as Record<string, unknown>)[OUTCOME_SCOPE_ROOT];
  if (!isRecord(root)) return;
  const entry = root[key];
  if (!isRecord(entry)) return;
  // Touch every field so a tracking view records the whole entry, not only
  // the parts this verdict happened to need: the explanation reads them all.
  const copy: Record<string, unknown> = {};
  for (const field of Object.keys(entry)) copy[field] = entry[field];
  return copy as unknown as OutcomeConditionSnapshot;
}

/**
 * Decide an outcome condition from its snapshot. Pure and synchronous.
 * `now` is the clock `for` is measured against (default: now).
 */
export function inspectOutcomeCondition(
  condition: OutcomeCondition,
  context: TemplateContext,
  now: Date = new Date(),
): OutcomeConditionInspection {
  const body = condition.outcome;
  const match = body.match ?? "any";
  const base = {
    match,
    outcomeId: body.id,
    label: body.id,
    total: 0,
    holdingCount: 0,
    satisfiedCount: 0,
    failing: [],
    failingCount: 0,
  } satisfies Partial<OutcomeConditionInspection>;

  const snapshot = readSnapshot({
    context,
    key: outcomeConditionKey(body, { subject: subjectFromScope(context) }),
  });
  if (!snapshot) {
    return {
      ...base,
      passed: undefined,
      error: `Outcome "${body.id}" was not read for this check, so the condition cannot be evaluated.`,
    };
  }
  const withSnapshot = { ...base, label: snapshot.label, snapshot };
  if (snapshot.error) {
    return { ...withSnapshot, passed: undefined, error: snapshot.error };
  }
  if (snapshot.noSubject) {
    const ifNoSubject = body.ifNoSubject ?? "fail";
    return {
      ...withSnapshot,
      passed: ifNoSubject === "pass",
      noSubject: { ifNoSubject },
      ...(ifNoSubject === "stop" ? { stop: true } : {}),
    };
  }

  const total = snapshot.total;
  const holdingCount = snapshot.holdingCount;
  const notHolding: OutcomeFailingMember[] = (snapshot.notHolding ?? []).map(
    (member) => ({ ...member, reason: "not-holding" as const }),
  );

  let requiredMs: number | undefined;
  let satisfiedCount = holdingCount;
  let shortFailing: OutcomeFailingMember[] = [];
  if (body.for !== undefined) {
    const required = durationToMs(body.for);
    if (required === null) {
      return {
        ...withSnapshot,
        total,
        holdingCount,
        passed: undefined,
        error: `The "for" duration of outcome "${body.id}" could not be resolved. Use seconds, minutes or hours.`,
      };
    }
    if (snapshot.heldSeconds === undefined) {
      return {
        ...withSnapshot,
        total,
        holdingCount,
        passed: undefined,
        error: `Since when outcome "${body.id}" holds was not read for this check, so "for" cannot be evaluated.`,
      };
    }
    requiredMs = required;
    const elapsedMs = Math.max(0, now.getTime() - Date.parse(snapshot.evaluatedAt));
    const heldMsOf = (seconds: number) => seconds * 1000 + elapsedMs;
    satisfiedCount = snapshot.heldSeconds.filter((s) => heldMsOf(s) >= required).length;
    shortFailing = (snapshot.shortestHolding ?? []).flatMap(
      (member): OutcomeFailingMember[] => {
        if (member.heldSeconds === undefined) {
          return [{ ...member, reason: "since-unknown" }];
        }
        const heldMs = heldMsOf(member.heldSeconds);
        return heldMs >= required
          ? []
          : [{ ...member, heldMs, reason: "too-short" }];
      },
    );
  }

  const passed =
    match === "any" ? satisfiedCount >= 1 : total > 0 && satisfiedCount === total;
  const failing = [...notHolding, ...shortFailing].slice(0, MAX_LISTED_MEMBERS);
  return {
    ...withSnapshot,
    passed,
    total,
    holdingCount,
    satisfiedCount,
    requiredMs,
    failing,
    failingCount: total - satisfiedCount,
  };
}

/** Thrown by the evaluator when an outcome condition cannot be evaluated. */
export class OutcomeConditionUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutcomeConditionUnavailableError";
  }
}

/**
 * Thrown by the evaluator when an outcome condition on this run's system
 * has `ifNoSubject: stop` and the run is about no system. The engine stops
 * the run WITHOUT error (like a `stop` step); a trigger gate does not start
 * the run.
 */
export class NoSubjectStopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoSubjectStopError";
  }
}

/** The message a no-subject stop carries (and the run's stop reason). */
export const NO_SUBJECT_STOP_REASON =
  "This run has no system, and a condition on this run's system is set to stop the run.";

/**
 * The evaluator's verdict: `passed`, or a thrown
 * {@link OutcomeConditionUnavailableError} (fail closed: callers block the run
 * or fail the step rather than act on a guessed verdict, which a surrounding
 * `not` would otherwise invert).
 */
export function evaluateOutcomeCondition(
  condition: OutcomeCondition,
  context: TemplateContext,
  now?: Date,
): boolean {
  const inspection = inspectOutcomeCondition(condition, context, now);
  if (inspection.stop) throw new NoSubjectStopError(NO_SUBJECT_STOP_REASON);
  if (inspection.passed === undefined) {
    throw new OutcomeConditionUnavailableError(
      inspection.error ?? `Outcome "${condition.outcome.id}" could not be evaluated.`,
    );
  }
  return inspection.passed;
}
