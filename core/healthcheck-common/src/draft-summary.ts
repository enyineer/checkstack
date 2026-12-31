/**
 * Plain-language description of a health check draft. ONE implementation for
 * the editor's review summary above Save and the AI propose / update dry-run
 * summary, so a person and an agent read the same sentences.
 */
import {
  OPERATOR_LABELS,
  countLabel,
  formatDuration,
  isAssertionGroup,
  normalizeAssertionSet,
  ruleSentence,
  type AssertableFieldDto,
  type AssertionSet,
  type GroupMode,
  type RuleExpectedType,
  type RuleMatchMode,
  type RuleSeverity,
  unknownName,
} from "@checkstack/common";
import type { AssignmentDefaults } from "./assignment-defaults";
import { DEFAULT_STATE_THRESHOLDS, type StateThresholds } from "./schemas-assignment";

/** A rule as far as a sentence needs it. */
export interface SentenceRule {
  field: string;
  jsonPath?: string;
  operator: keyof typeof OPERATOR_LABELS;
  value?: unknown;
  match?: RuleMatchMode;
  index?: number;
  expectedType?: RuleExpectedType;
}

/** "Status code is 200", "Every value of field items[*].ok in the response body is true". */
export function describeRule({
  rule,
  assertable,
}: {
  rule: SentenceRule;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): string {
  const field = assertable.find((candidate) => candidate.field === rule.field);
  return ruleSentence({
    label: field?.label ?? rule.field,
    ...(rule.jsonPath ? { jsonPath: rule.jsonPath } : {}),
    operator: rule.operator,
    ...(rule.value === undefined ? {} : { value: rule.value }),
    ...(field?.unit ? { unit: field.unit } : {}),
    ...(rule.expectedType ? { expectedType: rule.expectedType } : {}),
    ...(rule.match ? { match: rule.match } : {}),
    ...(rule.index === undefined ? {} : { index: rule.index }),
  });
}

const GROUP_JOIN: Record<GroupMode, string> = {
  all: "all of",
  any: "any of",
  none: "none of",
};

/** Rules of one check item, split by what a failure does to the run. */
export function describeAssertionSet({
  set,
  assertable,
}: {
  set: AssertionSet;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): Record<RuleSeverity, string[]> {
  const out: Record<RuleSeverity, string[]> = { unhealthy: [], degraded: [] };
  for (const item of set) {
    if (isAssertionGroup(item)) {
      const members = item.rules.map((rule) => describeClause({ rule, assertable }));
      const name = item.label ? `${item.label}: ` : "";
      out[item.severity].push(`${name}${GROUP_JOIN[item.mode]} (${members.join("; ")})`);
      continue;
    }
    out[item.severity].push(describeClause({ rule: item, assertable }));
  }
  return out;
}

/** Sentence starts that are not a field label, so they are lowercased mid-sentence. */
const MID_SENTENCE_LEAD = /^(Every value of|Any value of|No value of|Field|Item \d+ of) /;

/**
 * A rule as a clause inside a summary sentence ("... unless X, and Y"): a
 * leading quantifier or "field ..." is not capitalized mid-sentence ("and any value of ..."),
 * and an Optional rule says so, since it does not fail on a missing field.
 */
function describeClause({
  rule,
  assertable,
}: {
  rule: SentenceRule & { optional?: boolean };
  assertable: ReadonlyArray<AssertableFieldDto>;
}): string {
  const sentence = describeRule({ rule, assertable });
  const clause = MID_SENTENCE_LEAD.test(sentence)
    ? sentence.charAt(0).toLowerCase() + sentence.slice(1)
    : sentence;
  return rule.optional ? `${clause} (optional: skipped when missing)` : clause;
}

/** "3 failed runs in a row (about 3 min at a 1 min interval)". */
export function describeThresholds({
  thresholds,
  intervalSeconds,
}: {
  thresholds: StateThresholds | null | undefined;
  intervalSeconds: number;
}): string {
  const effective = thresholds ?? DEFAULT_STATE_THRESHOLDS;
  const about = (runs: number) =>
    intervalSeconds > 0 ? `, about ${formatDuration({ ms: runs * intervalSeconds * 1000 })}` : "";
  if (effective.mode === "window") {
    return `Degraded at ${effective.degraded.minFailureCount} and Down at ${effective.unhealthy.minFailureCount} failed runs out of the last ${effective.windowSize}`;
  }
  const d = effective.degraded.minFailureCount;
  const u = effective.unhealthy.minFailureCount;
  return `Degraded after ${d} failed run${d === 1 ? "" : "s"} in a row${about(d)}; Down after ${u}${about(u)}`;
}

/** Input of {@link describeHealthCheckDraft}. */
export interface DescribeDraftInput {
  name: string;
  strategyLabel: string;
  intervalSeconds: number;
  collectors: ReadonlyArray<{
    collectorId: string;
    assertions?: unknown;
  }>;
  /** Collector id -> label and assertable fields. */
  collectorInfo: (collectorId: string) =>
    | { label: string; assertable: ReadonlyArray<AssertableFieldDto> }
    | undefined;
  assignmentDefaults?: AssignmentDefaults;
  /** The thresholds of the check type while the check sets none; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  /** Names of the systems the check runs on (undefined = unknown). */
  systemNames?: ReadonlyArray<string>;
  /** Satellite id -> name, for the locations line. */
  satelliteName?: (id: string) => string | undefined;
  /**
   * The run volume over the assigned systems' environments and locations,
   * when the caller knows them (the editor). Without it the first line says
   * the runs a day per environment and location.
   */
  runVolume?: { runsPerDay: number; breakdown: string };
}

/**
 * "HTTP/HTTPS Health Check" -> "an HTTP/HTTPS check": no doubled "check" when
 * the strategy label already ends in it, and the article follows the sound.
 */
export function checkKind(strategyLabel: string): string {
  // Word-based (not a trailing-whitespace regex) to stay linear on any input.
  const words = strategyLabel.split(" ").filter((word) => word !== "");
  if (words.at(-1)?.toLowerCase() === "check") words.pop();
  if (words.at(-1)?.toLowerCase() === "health") words.pop();
  // Sentence-case type names ("Script", "Ping") read lowercase mid-sentence;
  // acronyms ("HTTP or HTTPS", "SSH"), mixed case ("MySQL", "gRPC") and
  // product names keep their spelling.
  const first = words[0];
  if (first !== undefined && /^[A-Z][a-z]+$/.test(first) && !PROPER_NOUNS.has(first)) {
    words[0] = first.toLowerCase();
  }
  const base = words.join(" ") || "health";
  const article = /^([aeiou]|(http|ssh|sql|smtp|rcon|rdap|ldap|mqtt|ftp|html|snmp)\b)/i.test(base) ? "an" : "a";
  return `${article} ${base} check`;
}

/** Product names that stay capitalized mid-sentence. */
const PROPER_NOUNS = new Set(["Redis", "Jenkins", "Minecraft", "Docker", "Podman", "Kubernetes"]);

/**
 * "every 5 minutes", but "every minute" rather than "every 1 minute".
 */
export function everyInterval(intervalSeconds: number): string {
  const duration = formatDuration({ ms: intervalSeconds * 1000 });
  const single = /^1 ([a-z]+)$/.exec(duration);
  return single ? `every ${single[1]}` : `every ${duration}`;
}

function runsPerDay(intervalSeconds: number): number {
  return intervalSeconds > 0 ? Math.floor(86_400 / intervalSeconds) : 0;
}

function aboutRunsADay(runs: number): string {
  return `about ${runs.toLocaleString("en-US")} ${runs === 1 ? "run" : "runs"} a day`;
}

/**
 * The review summary: one line per topic, in reading order. Every line is a
 * full sentence.
 */
export function describeHealthCheckDraft(input: DescribeDraftInput): string[] {
  const lines: string[] = [];
  const every = everyInterval(input.intervalSeconds);
  const defaults = input.assignmentDefaults ?? {};
  const locations: string[] = [];
  if (defaults.includeLocal !== false) locations.push("the Checkstack server");
  for (const id of defaults.satelliteIds ?? []) {
    locations.push(input.satelliteName?.(id) ?? "a satellite");
  }
  const volume = input.runVolume
    ? `${aboutRunsADay(input.runVolume.runsPerDay)}, ${input.runVolume.breakdown}`
    : `${aboutRunsADay(runsPerDay(input.intervalSeconds))} per environment and location`;
  lines.push(
    `${input.name || "This check"} runs ${checkKind(input.strategyLabel)} ${every} from ${
      locations.length > 0 ? locations.join(", ") : "no location"
    } (${volume}).`,
  );

  if (input.systemNames !== undefined) {
    const environments =
      defaults.environmentIds === undefined || defaults.environmentIds === null
        ? "every environment of each system"
        : defaults.environmentIds.length === 0
          ? "no environment"
          : `${defaults.environmentIds.length} chosen environment${defaults.environmentIds.length === 1 ? "" : "s"}`;
    lines.push(
      input.systemNames.length === 0
        ? "It is not assigned to a system, so it will not run until you assign one."
        : `It runs on ${input.systemNames.length === 1 ? input.systemNames[0] : countLabel({ count: input.systemNames.length, singular: "system" })}, for ${environments}.`,
    );
  }

  let ruleCount = 0;
  for (const entry of input.collectors) {
    const info = input.collectorInfo(entry.collectorId);
    let set: AssertionSet = [];
    try {
      set = normalizeAssertionSet(entry.assertions ?? []);
    } catch {
      set = [];
    }
    const described = describeAssertionSet({ set, assertable: info?.assertable ?? [] });
    const label = info?.label ?? unknownName({ thing: "check item" });
    if (described.unhealthy.length > 0) {
      lines.push(`${label}: a run fails unless ${described.unhealthy.join(", and ")}.`);
    }
    if (described.degraded.length > 0) {
      lines.push(`${label}: a run is Degraded unless ${described.degraded.join(", and ")}.`);
    }
    ruleCount += described.unhealthy.length + described.degraded.length;
  }
  if (ruleCount === 0) {
    lines.push("A run passes as long as the probe completes (no rules).");
  }

  lines.push(
    `${describeThresholds({ thresholds: defaults.stateThresholds ?? input.strategyThresholds, intervalSeconds: input.intervalSeconds })}.`,
  );
  return lines;
}
