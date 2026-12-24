import type { ClauseDraft } from "./draft";
import {
  evaluateBoolean,
  parseCondition,
  type FilterRegistry,
  type TemplateContext,
} from "@checkstack/template-engine";
import { countLabel, extractErrorMessage, formatDuration } from "@checkstack/common";
import {
  explain,
  isSubjectTarget,
  joinExplanation,
  type Condition,
  type ExplanationText,
  type NumericStateCondition,
  type OutcomeCondition,
  type StateCondition,
  type TimeCondition,
} from "@checkstack/automation-common";
import { classifyCondition } from "../dispatch/condition";
import { stateWord } from "../outcomes/outcome-conditions";
import { inspectOutcomeCondition } from "../outcomes/outcome-condition-inspect";
import {
  inspectNumericStateCondition,
  inspectStateCondition,
  inspectTimeCondition,
} from "../dispatch/structured-conditions";
import { describeValue, explainFilter, readableExpression, readableValue } from "./explain-filter";
import { noNames, type ReaderName } from "./reader-names";

/** The clock a `time` condition is explained against. */
export interface ExplainClock {
  now: Date;
  /**
   * When the check is known to have happened somewhere in `[now, until]`
   * (a step's start and finish), a time verdict that differs at `until`
   * is called out: the time window began or ended while the step ran.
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
  clauses: ClauseDraft[];
}

interface Node {
  passed: boolean | undefined;
  error?: string;
  clauses: ClauseDraft[];
}

interface ExplainContext {
  scope: TemplateContext;
  filters: FilterRegistry;
  clock: ExplainClock;
  healthNote?: string;
  names: ReaderName;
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
  names = noNames,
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
  /** Names of the systems a part mentions, as the reader may see them. */
  names?: ReaderName;
}): ConditionExplanation {
  return explainNode({
    condition,
    depth: 0,
    ctx: { scope: scope as TemplateContext, filters, clock, healthNote, names },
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
            expression: "This must not be the case",
            passed,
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
          kind === "and" ? "All of these" : "At least one of these",
        passed: verdict.passed,
        actual: `${holding} of ${nodes.length}`,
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
    names: ctx.names,
  }).clauses;
  if (parts.length <= 1) {
    return {
      passed,
      error,
      clauses: [
        {
          ...readableExpression({ expression, names: ctx.names }),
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
      { expression: "All of these", passed, error, depth },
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
  const subject = typeof value === "number" ? String(value) : readableValue(value);
  const expected = describeBounds({ above, below });
  const expression = `${subject} is ${expected}`;
  try {
    const outcome = inspectNumericStateCondition(condition, ctx.scope, ctx.filters);
    const actual =
      outcome.value === null
        ? `${shorten(describeValue(outcome.raw))} (not a number, so this is never the case)`
        : String(outcome.value);
    const detail =
      typeof value === "string" && /\bhealth\./.test(value)
        ? ctx.healthNote
        : undefined;
    return {
      passed: outcome.passed,
      clauses: [
        { expression, passed: outcome.passed, actual, detail, depth },
      ],
    };
  } catch (error_) {
    const error = extractErrorMessage(error_);
    return {
      passed: undefined,
      error,
      clauses: [{ expression, error, depth }],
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
  return "within no limits, so this is never the case";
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
      ? "This day of the week is not one of them."
      : outcome.failedOn === "window"
        ? "It was outside this time."
        : undefined;
  return {
    passed: outcome.passed,
    clauses: [
      {
        expression: `Time is ${expected}`,
        passed: outcome.passed,
        actual,
        detail: joinExplanation([
          explain`Checked at ${ctx.clock.now}.`,
          reason,
          edgeNote({ condition, clock: ctx.clock, passed: outcome.passed }),
        ]),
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
}): ExplanationText | undefined {
  if (!clock.until) return undefined;
  const later = inspectTimeCondition(condition, clock.until);
  if (later.passed === passed) return undefined;
  return explain`This time ${later.passed ? "began" : "ended"} while the step ran, so at ${clock.until} the answer was already ${later.passed ? "yes" : "no"}.`;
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
        ? "a time that could not be read"
        : heldDuration(outcome.requiredMs);
  const expected =
    dwell === undefined
      ? status
      : `${status} for at least ${requiredText ?? "the time you set"}`;
  const actual = outcome.found
    ? `${shorten(describeValue(outcome.actualStatus))} for ${heldDuration(outcome.heldMs ?? 0)}`
    : "no data";
  let detail: string | undefined;
  switch (outcome.failedOn) {
    case "missing": {
      detail =
        "Checkstack read no health for this system. It reads it for the system the run is about, and for systems the automation names.";
      break;
    }
    case "invalid-duration": {
      detail = "The time to wait for could not be read, so the answer is no.";
      break;
    }
    case "duration": {
      detail = "The status is right, but it has not lasted long enough.";
      break;
    }
    default:
  }
  return {
    passed: outcome.passed,
    clauses: [
      {
        expression: `${ctx.names({ kind: "system", id: entity })} is ${expected}`,
        passed: outcome.passed,
        actual,
        detail: joinExplanation([detail, ctx.healthNote]),
        depth,
      },
    ],
  };
}

function plural({ count, one, many }: { count: number; one: string; many: string }): string {
  return countLabel({ count, singular: one, plural: many });
}

/**
 * An outcome condition: one head part ("3 of 14 systems") with where those
 * systems come from, then up to 10 systems that keep it from being met, each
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
  const { match, total, label, snapshot } = inspection;
  const dwell = condition.outcome.for;
  const requiredText =
    inspection.requiredMs === undefined ? undefined : heldDuration(inspection.requiredMs);
  const subjectTarget = isSubjectTarget(condition.outcome.target);
  const scopeText = subjectTarget
    ? match === "all"
      ? "all of this run's systems"
      : "this run's system"
    : match === "all"
      ? "all of the chosen systems"
      : "any of the chosen systems";
  const expression = `${label}: ${scopeText}${
    dwell === undefined ? "" : `, for at least ${requiredText ?? "the time you set"}`
  }`;

  if (inspection.noSubject) {
    const option = inspection.noSubject.ifNoSubject;
    const outcomeText =
      option === "pass"
        ? "You chose that this counts as met then."
        : option === "stop"
          ? "You chose that the run ends here then, without an error."
          : "This counts as not met then. You can change that in the condition.";
    return {
      passed: inspection.passed,
      clauses: [
        {
          expression,
          passed: inspection.passed,
          actual: "this run is not about a system",
          detail: outcomeText,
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
          error: inspection.error,
          detail: ctx.healthNote,
          depth,
        },
      ],
    };
  }

  const actual = `${inspection.satisfiedCount} of ${total}`;

  const detailParts: ExplanationText[] = [];
  if (snapshot) {
    detailParts.push(...snapshot.membership);
    if (snapshot.hiddenSystemCount > 0) {
      detailParts.push(
        `${plural({ count: snapshot.hiddenSystemCount, one: "system is", many: "systems are" })} left out, because the account the automation runs as may not see them.`,
      );
    }
    if (snapshot.missingCount > 0) {
      detailParts.push(
        `${plural({ count: snapshot.missingCount, one: "system has", many: "systems have" })} no data yet and ${snapshot.missingCount === 1 ? "is" : "are"} not counted.`,
      );
    }
    if (total === 0) {
      detailParts.push(
        "None of the chosen systems has data yet, so the answer is no.",
      );
    }
    if (dwell !== undefined && inspection.holdingCount !== inspection.satisfiedCount) {
      detailParts.push(
        `It is the case for ${inspection.holdingCount} now, for ${inspection.satisfiedCount} of them long enough.`,
      );
    }
    for (const issue of snapshot.issues) detailParts.push(issue);
    detailParts.push(explain`Checked at ${new Date(snapshot.evaluatedAt)}.`);
  }
  if (ctx.healthNote) detailParts.push(ctx.healthNote);

  const head: ClauseDraft = {
    expression,
    passed: inspection.passed,
    actual,
    detail: joinExplanation(detailParts),
    depth,
  };
  if (inspection.passed || inspection.failing.length === 0) {
    return { passed: inspection.passed, clauses: [head] };
  }

  const members: ClauseDraft[] = inspection.failing.map((member) => {
    const [systemId = member.id, environmentId] = member.id.split("::");
    const environment = environmentId
      ? ` in ${ctx.names({ kind: "environment", id: environmentId })}`
      : "";
    const who = `${ctx.names({ kind: "system", id: systemId })}${environment}`;
    let why: string | undefined;
    let memberActual: string | undefined;
    switch (member.reason) {
      case "not-holding": {
        memberActual = stateWord(member.state);
        break;
      }
      case "too-short": {
        memberActual = `only for ${heldDuration(member.heldMs ?? 0)}`;
        break;
      }
      case "since-unknown": {
        why = "It is the case, but since when is not known, so it does not count.";
        break;
      }
    }
    return {
      expression: who,
      passed: false,
      actual: memberActual,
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
      return "These are the values the step saw.";
    }
    case "run-snapshot": {
      return "These are the values the run saw.";
    }
    case "live": {
      return subject === "run"
        ? "This is the health now. The run may have seen something else."
        : "This is the health now.";
    }
    default: {
      return "There was no health to read.";
    }
  }
}

function formatHhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** A held/required time in the shared compact style: `90_000` -> `1m 30s`. */
function heldDuration(ms: number): string {
  return formatDuration({ ms: Math.max(0, ms), style: "compact", smallest: "s" });
}

function shorten(text: string): string {
  return text.length > MAX_ACTUAL ? `${text.slice(0, MAX_ACTUAL)}...` : text;
}
