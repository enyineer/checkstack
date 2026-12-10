import {
  evaluateBoolean,
  parseCondition,
  type FilterRegistry,
  type TemplateContext,
} from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import {
  isSubjectTarget,
  type Condition,
  type ExplanationClause,
  type NumericStateCondition,
  type OutcomeCondition,
  type StateCondition,
  type TimeCondition,
} from "@checkstack/automation-common";
import { classifyCondition } from "../dispatch/condition";
import { inspectOutcomeCondition } from "../outcomes/outcome-condition-inspect";
import {
  inspectNumericStateCondition,
  inspectStateCondition,
  inspectTimeCondition,
} from "../dispatch/structured-conditions";
import { describeValue, explainFilter } from "./explain-filter";

/**
 * The clock a `time` condition is explained against. `label` says in words
 * which moment it is ("now", "when the step ran"), so the reader knows why
 * the verdict may differ from what they see on their own clock.
 */
export interface ExplainClock {
  now: Date;
  label: string;
  /**
   * When the check is known to have happened somewhere in `[now, until]`
   * (a step's start and finish), a time verdict that differs at `until`
   * is called out: the window edge fell while the step ran.
   */
  until?: Date;
}

export interface ConditionExplanation {
  /** `undefined` when the condition could not be evaluated. */
  passed: boolean | undefined;
  /** The first evaluation error that decided the verdict. */
  error?: string;
  /**
   * Every part in document order. `depth` nests them: a part belongs to the
   * closest earlier part with a smaller depth (all / any / not heads).
   */
  clauses: ExplanationClause[];
}

interface Node {
  passed: boolean | undefined;
  error?: string;
  clauses: ExplanationClause[];
}

interface ExplainContext {
  scope: TemplateContext;
  filters: FilterRegistry;
  clock: ExplainClock;
  healthNote?: string;
}

const MAX_ACTUAL = 200;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * Explain ANY condition (text or structured) clause by clause, with the
 * values it actually read. Mirrors `evaluateCondition` exactly: it dispatches
 * through the same `classifyCondition` and calls the same leaf `inspect*`
 * functions, and its verdict follows the evaluator's short-circuit order (an
 * error after a deciding child does not count, just as the evaluator never
 * reaches it). Pure: reads only the scope the evaluator receives.
 */
export function explainCondition({
  condition,
  scope,
  filters,
  clock,
  healthNote,
}: {
  condition: Condition;
  scope: Record<string, unknown>;
  filters: FilterRegistry;
  clock: ExplainClock;
  /**
   * Where `health.*` in `scope` came from (see `describeHealthSource`),
   * added to every part that reads health so the reader knows whether it is
   * what the run saw or a live read.
   */
  healthNote?: string;
}): ConditionExplanation {
  return explainNode({
    condition,
    depth: 0,
    ctx: { scope: scope as TemplateContext, filters, clock, healthNote },
  });
}

function explainNode({
  condition,
  depth,
  ctx,
}: {
  condition: Condition;
  depth: number;
  ctx: ExplainContext;
}): Node {
  const node = classifyCondition(condition);
  switch (node.kind) {
    case "text": {
      return explainText({ expression: node.expression, depth, ctx });
    }
    case "and":
    case "or": {
      return explainGroup({ kind: node.kind, children: node.children, depth, ctx });
    }
    case "not": {
      const child = explainNode({ condition: node.child, depth: depth + 1, ctx });
      const passed = child.passed === undefined ? undefined : !child.passed;
      return {
        passed,
        error: child.error,
        clauses: [
          {
            expression: "Not: the part below must NOT hold",
            passed,
            actual:
              child.passed === undefined
                ? "it could not be evaluated"
                : child.passed
                  ? "it holds"
                  : "it does not hold",
            expected: "it does not hold",
            depth,
          },
          ...child.clauses,
        ],
      };
    }
    case "numeric_state": {
      return explainNumeric({ condition: node.condition, depth, ctx });
    }
    case "time": {
      return explainTime({ condition: node.condition, depth, ctx });
    }
    case "state": {
      return explainState({ condition: node.condition, depth, ctx });
    }
    case "outcome": {
      return explainOutcome({ condition: node.condition, depth, ctx });
    }
  }
}

/**
 * The evaluator's verdict for `every` / `some`: walk the children in order;
 * the first child that decides (false for all, true for any) wins, and an
 * error reached before it makes the whole group throw.
 */
function groupVerdict({
  kind,
  children,
}: {
  kind: "and" | "or";
  children: readonly Node[];
}): { passed: boolean | undefined; error?: string } {
  const deciding = kind === "and" ? false : true;
  for (const child of children) {
    if (child.passed === undefined) return { passed: undefined, error: child.error };
    if (child.passed === deciding) return { passed: deciding };
  }
  return { passed: !deciding };
}

function explainGroup({
  kind,
  children,
  depth,
  ctx,
}: {
  kind: "and" | "or";
  children: readonly Condition[];
  depth: number;
  ctx: ExplainContext;
}): Node {
  const nodes = children.map((child) =>
    explainNode({ condition: child, depth: depth + 1, ctx }),
  );
  const verdict = groupVerdict({ kind, children: nodes });
  const holding = nodes.filter((n) => n.passed === true).length;
  return {
    ...verdict,
    clauses: [
      {
        expression:
          kind === "and"
            ? "All of these must hold"
            : "At least one of these must hold",
        passed: verdict.passed,
        actual: `${holding} of ${nodes.length} hold`,
        expected: kind === "and" ? `${nodes.length} of ${nodes.length}` : "at least 1",
        depth,
      },
      ...nodes.flatMap((n) => n.clauses),
    ],
  };
}

function explainText({
  expression,
  depth,
  ctx,
}: {
  expression: string;
  depth: number;
  ctx: ExplainContext;
}): Node {
  // The verdict comes from the evaluator's own call; `explainFilter` only
  // adds the per-`&&` breakdown and the actual values.
  let passed: boolean | undefined;
  let error: string | undefined;
  try {
    passed = evaluateBoolean(parseCondition(expression), ctx.scope, {
      filters: ctx.filters,
    });
  } catch (error_) {
    error = extractErrorMessage(error_);
  }
  const parts = explainFilter({
    filter: expression,
    scope: ctx.scope as Record<string, unknown>,
    filters: ctx.filters,
  }).clauses;
  if (parts.length <= 1) {
    return {
      passed,
      error,
      clauses: [
        {
          expression,
          passed,
          actual: parts[0]?.actual,
          error,
          depth,
        },
      ],
    };
  }
  if (depth === 0) {
    // A bare text condition reads like a trigger filter: one line per `&&`
    // part, with no heading repeating the whole expression.
    return { passed, error, clauses: parts.map((part) => ({ ...part, depth })) };
  }
  return {
    passed,
    error,
    clauses: [
      { expression, passed, error, depth },
      ...parts.map((part) => ({ ...part, depth: depth + 1 })),
    ],
  };
}

function explainNumeric({
  condition,
  depth,
  ctx,
}: {
  condition: NumericStateCondition;
  depth: number;
  ctx: ExplainContext;
}): Node {
  const { value, above, below } = condition.numeric_state;
  const subject = typeof value === "number" ? String(value) : value;
  const expected = describeBounds({ above, below });
  const expression = `${subject} is ${expected}`;
  try {
    const outcome = inspectNumericStateCondition(condition, ctx.scope, ctx.filters);
    const actual =
      outcome.value === null
        ? `${shorten(describeValue(outcome.raw))} (not a number, so it never matches)`
        : String(outcome.value);
    const detail =
      typeof value === "string" && /\bhealth\./.test(value)
        ? ctx.healthNote
        : undefined;
    return {
      passed: outcome.passed,
      clauses: [
        { expression, passed: outcome.passed, actual, expected, detail, depth },
      ],
    };
  } catch (error_) {
    const error = extractErrorMessage(error_);
    return {
      passed: undefined,
      error,
      clauses: [{ expression, expected, error, depth }],
    };
  }
}

function describeBounds({
  above,
  below,
}: {
  above?: number;
  below?: number;
}): string {
  if (above !== undefined && below !== undefined) {
    return `above ${above} and below ${below}`;
  }
  if (above !== undefined) return `above ${above}`;
  if (below !== undefined) return `below ${below}`;
  return "within no bounds (never matches)";
}

function explainTime({
  condition,
  depth,
  ctx,
}: {
  condition: TimeCondition;
  depth: number;
  ctx: ExplainContext;
}): Node {
  const { after, before, weekday } = condition.time;
  const outcome = inspectTimeCondition(condition, ctx.clock.now);
  const parts: string[] = [];
  if (after !== undefined && before !== undefined) {
    parts.push(
      `from ${after} to ${before}${outcome.overnight ? " (across midnight)" : ""}`,
    );
  } else if (after !== undefined) {
    parts.push(`at or after ${after}`);
  } else if (before !== undefined) {
    parts.push(`before ${before}`);
  }
  if (weekday) {
    parts.push(`on ${weekday.toSorted((a, b) => a - b).map((d) => WEEKDAYS[d]).join(", ")}`);
  }
  const expected = `${parts.join(" ")} (${outcome.timezone})`;
  const actual = `${WEEKDAYS[outcome.weekday]} ${formatHhmm(outcome.minutes)} (${outcome.timezone})`;
  const reason =
    outcome.failedOn === "weekday"
      ? " The weekday is not allowed."
      : outcome.failedOn === "window"
        ? " The time is outside the window."
        : "";
  return {
    passed: outcome.passed,
    clauses: [
      {
        expression: `Time is ${expected}`,
        passed: outcome.passed,
        actual,
        expected,
        detail: `Checked against ${ctx.clock.label} (${ctx.clock.now.toISOString()}), read in the ${outcome.timezone} timezone.${reason}${edgeNote({ condition, clock: ctx.clock, passed: outcome.passed })}`,
        depth,
      },
    ],
  };
}

/**
 * The time verdict at the end of the clock's interval, when it differs from
 * the verdict at its start: the check ran somewhere in between, so either
 * could be what dispatch saw.
 */
function edgeNote({
  condition,
  clock,
  passed,
}: {
  condition: TimeCondition;
  clock: ExplainClock;
  passed: boolean;
}): string {
  if (!clock.until) return "";
  const later = inspectTimeCondition(condition, clock.until);
  if (later.passed === passed) return "";
  return ` A window edge fell while the step ran: at ${clock.until.toISOString()} (${WEEKDAYS[later.weekday]} ${formatHhmm(later.minutes)}) it ${later.passed ? "holds" : "does not hold"}, so the recorded verdict may come from either side of it.`;
}

function explainState({
  condition,
  depth,
  ctx,
}: {
  condition: StateCondition;
  depth: number;
  ctx: ExplainContext;
}): Node {
  const { entity, status, for: dwell } = condition.state;
  const outcome = inspectStateCondition(condition, ctx.scope);
  const requiredText =
    outcome.requiredMs === undefined
      ? undefined
      : outcome.requiredMs === null
        ? "an unresolvable duration"
        : formatDuration(outcome.requiredMs);
  const expected =
    dwell === undefined
      ? status
      : `${status} for at least ${requiredText ?? "the configured duration"}`;
  const actual = outcome.found
    ? `${shorten(describeValue(outcome.actualStatus))} for ${formatDuration(outcome.heldMs ?? 0)}`
    : "(no health data for this system)";
  let detail: string | undefined;
  switch (outcome.failedOn) {
    case "missing": {
      detail =
        "There was no health entry for this system, so the condition is false. A system is only loaded when it is the trigger's context system or listed in the automation's uses_state.";
      break;
    }
    case "invalid-duration": {
      detail = "The `for` duration could not be resolved, so the condition is false.";
      break;
    }
    case "duration": {
      detail = "The system is in the right status but has not held it long enough.";
      break;
    }
    default:
  }
  return {
    passed: outcome.passed,
    clauses: [
      {
        expression: `System ${JSON.stringify(entity)} is ${expected}`,
        passed: outcome.passed,
        actual,
        expected,
        detail: [detail, ctx.healthNote].filter(Boolean).join(" ") || undefined,
        depth,
      },
    ],
  };
}

function plural({ count, one, many }: { count: number; one: string; many: string }): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * An outcome condition: one head clause ("3 of 14 hold; match all") with the
 * membership source, then up to 10 members that keep it from holding, each
 * with its actual state and why. The verdict is `inspectOutcomeCondition`'s,
 * the same function the evaluator calls.
 */
function explainOutcome({
  condition,
  depth,
  ctx,
}: {
  condition: OutcomeCondition;
  depth: number;
  ctx: ExplainContext;
}): Node {
  const inspection = inspectOutcomeCondition(condition, ctx.scope, ctx.clock.now);
  const { match, total, label, outcomeId, snapshot } = inspection;
  const dwell = condition.outcome.for;
  const requiredText =
    inspection.requiredMs === undefined ? undefined : formatDuration(inspection.requiredMs);
  const subjectTarget = isSubjectTarget(condition.outcome.target);
  const scopeText = subjectTarget
    ? match === "all"
      ? "all of this run's systems"
      : "this run's system"
    : match === "all"
      ? "every targeted system"
      : "any targeted system";
  const expression = `${label} (${outcomeId}): ${scopeText}${
    dwell === undefined ? "" : ` for at least ${requiredText ?? "the configured duration"}`
  }`;

  if (inspection.noSubject) {
    const option = inspection.noSubject.ifNoSubject;
    const outcomeText =
      option === "pass"
        ? "The condition is set to pass when the run has no system, so it passes."
        : option === "stop"
          ? "The condition is set to stop the run when the run has no system, so the run stops here without an error."
          : "The condition is set to fail when the run has no system (the default), so it does not hold.";
    return {
      passed: inspection.passed,
      clauses: [
        {
          expression,
          passed: inspection.passed,
          actual: "This run has no system",
          expected: "the run is about at least one system",
          detail: `${outcomeText} A run gets its system from an outcome trigger, a trigger about a system, or a set_subject step.`,
          depth,
        },
      ],
    };
  }

  if (inspection.passed === undefined) {
    return {
      passed: undefined,
      error: inspection.error,
      clauses: [
        {
          expression,
          actual: "it could not be evaluated",
          expected: "it holds",
          error: inspection.error,
          detail: ctx.healthNote,
          depth,
        },
      ],
    };
  }

  const expected =
    match === "all"
      ? total === 0
        ? "every targeted system (and at least one)"
        : `${total} of ${total}`
      : "at least 1";
  const actual = `${inspection.satisfiedCount} of ${total} hold; match ${match}`;

  const detailParts: string[] = [];
  if (snapshot) {
    if (snapshot.membership.length > 0) {
      detailParts.push(`Members: ${snapshot.membership.join(" ")}`);
    }
    if (snapshot.hiddenSystemCount > 0) {
      detailParts.push(
        `${plural({ count: snapshot.hiddenSystemCount, one: "system is", many: "systems are" })} left out because the automation's service account cannot read them.`,
      );
    }
    if (snapshot.missingCount > 0) {
      detailParts.push(
        `${plural({ count: snapshot.missingCount, one: "instance has", many: "instances have" })} no state yet and ${snapshot.missingCount === 1 ? "is" : "are"} not counted.`,
      );
    }
    if (total === 0) {
      detailParts.push(
        match === "all"
          ? "No targeted system has this outcome's state, so \"all\" does not hold."
          : "No targeted system has this outcome's state, so none can hold.",
      );
    }
    if (dwell !== undefined && inspection.holdingCount !== inspection.satisfiedCount) {
      detailParts.push(
        `${inspection.holdingCount} hold now, ${inspection.satisfiedCount} of them for long enough.`,
      );
    }
    for (const issue of snapshot.issues) detailParts.push(issue);
    detailParts.push(`Read at ${snapshot.evaluatedAt}.`);
  }
  if (ctx.healthNote) detailParts.push(ctx.healthNote);

  const head: ExplanationClause = {
    expression,
    passed: inspection.passed,
    actual,
    expected,
    detail: detailParts.join(" ") || undefined,
    depth,
  };
  if (inspection.passed || inspection.failing.length === 0) {
    return { passed: inspection.passed, clauses: [head] };
  }

  const members: ExplanationClause[] = inspection.failing.map((member) => {
    const who = member.name ? `${member.name} (${member.id})` : member.id;
    let why: string;
    let memberActual: string | undefined;
    switch (member.reason) {
      case "not-holding": {
        why = `It does not hold for this system.`;
        memberActual = member.state;
        break;
      }
      case "too-short": {
        why = `It holds, but only for ${formatDuration(member.heldMs ?? 0)}.`;
        memberActual = `held for ${formatDuration(member.heldMs ?? 0)}`;
        break;
      }
      case "since-unknown": {
        why = "It holds, but since when is not known, so it does not count for \"for\".";
        memberActual = "held for an unknown time";
        break;
      }
    }
    return {
      expression: who,
      passed: false,
      actual: memberActual,
      expected: requiredText ? `${label} for at least ${requiredText}` : label,
      detail: why,
      depth: depth + 1,
    };
  });
  const unlisted = inspection.failingCount - inspection.failing.length;
  if (unlisted > 0) {
    members.push({
      expression: `${plural({ count: unlisted, one: "more system", many: "more systems" })} not shown`,
      passed: false,
      depth: depth + 1,
    });
  }
  return { passed: inspection.passed, clauses: [head, ...members] };
}

/** Where the `health.*` an explanation read came from. */
export type HealthSource = "step-record" | "run-snapshot" | "live" | "none";

/** One sentence naming the health source, for a clause's detail. */
export function describeHealthSource({
  source,
  subject,
}: {
  source: HealthSource;
  /** `run`: explaining a past run; `check`: checking an event now. */
  subject: "run" | "check";
}): string {
  switch (source) {
    case "step-record": {
      return "Health and variables as the step saw them, recorded when it checked the condition.";
    }
    case "run-snapshot": {
      return "Health read from the run's saved state, as the run saw it.";
    }
    case "live": {
      return subject === "run"
        ? "Health read live now, because the run's saved state is only kept while it runs or waits; the run may have seen a different value."
        : "Health read live at the time of this check, the way dispatch reads it.";
    }
    default: {
      return "No health data was loaded for this check.";
    }
  }
}

function formatHhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** `90_000` -> `1m 30s`; `0` -> `0s`. */
export function formatDuration(ms: number): string {
  let seconds = Math.max(0, Math.floor(ms / 1000));
  const units: Array<[string, number]> = [
    ["d", 86_400],
    ["h", 3600],
    ["m", 60],
  ];
  const out: string[] = [];
  for (const [label, size] of units) {
    if (seconds >= size) {
      out.push(`${Math.floor(seconds / size)}${label}`);
      seconds %= size;
    }
  }
  if (seconds > 0 || out.length === 0) out.push(`${seconds}s`);
  return out.join(" ");
}

function shorten(text: string): string {
  return text.length > MAX_ACTUAL ? `${text.slice(0, MAX_ACTUAL)}...` : text;
}
