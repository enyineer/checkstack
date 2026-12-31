/**
 * Why a stored health-check run ended the way it did, in plain words. ONE
 * builder for every surface that explains a run: the run detail headline and
 * rule list (through `runToResultEnvelope`), the run-history rows, the
 * failing-rule filter and the AI / MCP run tools (`getRunById`,
 * `getDetailedHistory` carry it as `explanation`).
 *
 * Two rules keep a failed run readable:
 *
 * - Every check item (collector instance) has its own name. A check with five
 *   pattern-occurrence collectors names each by its pattern, never five times
 *   "Pattern occurrence" ({@link collectorItemLabels}).
 * - Every rule is said in its field's LABEL and attributed to its item:
 *   "“Player <*> was kicked” pattern: occurrences 1, expected less than 1",
 *   never "occurrenceCount: expected ...".
 */
import {
  RuleOperatorSchema,
  expectedPhrase,
  ruleFailureClause,
  ruleSentence,
  ruleSubject,
  type CollectorResultContractDto,
  type RuleOperator,
  unknownName,
} from "@checkstack/common";
import { z } from "zod";
import {
  AssertionOutcomeSchema,
  CollectorVerdictRecordSchema,
  type AssertionOutcome,
} from "./assertion-analytics";
import { collectorErrorOf } from "./check-item-grade";
import { TransportRecordSchema, transportCause, transportSentence } from "./transport-words";

// ─── Schemas (served on getRunById / getDetailedHistory) ───────────────────

/**
 * One result field of ONE check item in words, for a field its result contract
 * cannot name because it depends on the item's settings: a multi-step request
 * stores `steps.check_out.statusCode`, and only the settings know that step is
 * called "Check out".
 */
export const ResultFieldWordsSchema = z.object({
  /** The stored field key. */
  field: z.string(),
  /** Set when the words are for one path inside the field. */
  jsonPath: z.string().optional(),
  /** What the field is called: "Status code". */
  label: z.string(),
  /** The path inside the field as a person would write it: `$.name`. */
  path: z.string().optional(),
  unit: z.string().optional(),
  /** The part of the item it belongs to: "Check out". */
  part: z.string().optional(),
  /** The stored value in words, when the stored one names keys. */
  value: z.string().optional(),
  /** What to say when a rule on it fails, where "<label> <value>, expected ..." reads badly. */
  failure: z.object({ part: z.string().optional(), text: z.string() }).optional(),
  /**
   * The field only sums up the other ones (did every step pass), so a rule on
   * it is no failure of its own next to theirs.
   */
  sumsUp: z.boolean().optional(),
});
export type ResultFieldWords = z.infer<typeof ResultFieldWordsSchema>;

export const RunExplanationItemSchema = z.object({
  /** The collector entry id (the key of the item in the run result). */
  entryId: z.string(),
  /** Fully-qualified collector id, when known. */
  collectorId: z.string().optional(),
  /** The item's distinguishing name ("GET https://api/health"). */
  label: z.string(),
  /** Why the item could not complete (a transport failure), when it could not. */
  error: z.string().optional(),
  /** The part of the item that error happened in: "Check out". */
  errorPart: z.string().optional(),
  /** The words of its fields that depend on the item's settings (one run only, not in lists). */
  fields: z.array(ResultFieldWordsSchema).optional(),
});
export type RunExplanationItem = z.infer<typeof RunExplanationItemSchema>;

export const RunExplanationRuleSchema = z.object({
  ruleId: z.string(),
  /** Stable across runs (field, path, operator, value): the failing-rule filter key. */
  key: z.string(),
  /** The check item (collector entry) the rule reads. */
  itemId: z.string(),
  itemLabel: z.string(),
  /** Where the rule looks: the part of the item ("Check out"), else the item. */
  where: z.string(),
  state: z.enum(["pass", "fail", "skipped", "error"]),
  /** True when this rule (or its group) set the run's verdict. */
  deciding: z.boolean(),
  /** The rule as configured, in field labels: "Occurrences is less than 1". */
  rule: z.string(),
  /**
   * What happened, prefixed with the item's name: "“…” pattern: occurrences
   * 1, expected less than 1" for a failure, the rule itself for a pass.
   */
  text: z.string(),
  /** The result field key the rule reads (`secondsSinceLastSample`). */
  field: z.string(),
  /** What the rule reads, in words: "Time since last sample". */
  fieldLabel: z.string(),
  /**
   * The field's failure phrase from its collector contract ("stopped receiving
   * samples"), when the collector is known and declares the field.
   */
  symptom: z.string().optional(),
  /** The observed value as display text, with its unit ("786 s"). Absent when nothing was read. */
  actual: z.string().optional(),
  /**
   * The observed value as a number, for a rule that compares sizes ("less
   * than", "at least"), with the direction that breaks the rule further.
   * Absent for a rule on equality or text, where no direction is worse.
   */
  measured: z
    .object({
      value: z.number(),
      unit: z.string().optional(),
      worseWhen: z.enum(["higher", "lower"]),
    })
    .optional(),
  /** What the rule expects, without the word "expected" ("less than 180 s"). */
  expected: z.string().optional(),
  /** True when this rule counts against the run (deciding, or a failing rule of a failing group). */
  failing: z.boolean(),
});
export type RunExplanationRule = z.infer<typeof RunExplanationRuleSchema>;

export const RunExplanationSchema = z
  .object({
    /** One plain sentence saying why a non-passing run did not pass. */
    headline: z.string().optional(),
    /** Where the check connects to ("orders-db:5432"), when its settings say so. */
    target: z.string().optional(),
    /** Every check item of the run, with its distinguishing name. */
    items: z.array(RunExplanationItemSchema),
    /** Every rule outcome, failing and deciding first. */
    rules: z.array(RunExplanationRuleSchema),
  })
  .describe(
    "Why the run ended as it did: a one-line headline, each check item (collector) by its distinguishing name, and every rule in field labels attributed to its item.",
  );
export type RunExplanation = z.infer<typeof RunExplanationSchema>;

// ─── Check item names ───────────────────────────────────────────────────────

/** What the builders need to know about each collector entry of the check. */
export interface EnvelopeCollectorInfo {
  entryId: string;
  /** Collector display name ("HTTP request"). */
  label: string;
  /**
   * The instance's own name from the collector (`describeInstance`):
   * "GET https://api/health". Preferred over `label`.
   */
  instanceLabel?: string;
  /** Fully-qualified collector id. */
  collectorId?: string;
  /**
   * What one instance of the collector is called ("request" / "requests"), from
   * the collector definition (`instanceNoun`, required there). Absent only for
   * an entry whose collector is not installed, so there is no definition to
   * ask; counts then say "items".
   */
  instanceNoun?: { singular: string; plural: string };
  /** Position of the entry in the check's config, for stable numbering. */
  order?: number;
  contract?: CollectorResultContractDto;
  /** The words of its fields that depend on the item's settings. */
  fields?: ReadonlyArray<ResultFieldWords>;
  /** Its stored error in words, and the part of the item it happened in, when the stored one names keys. */
  error?: { part?: string; text: string };
}

/** The words of a field (or of one path inside it) that depend on the item's settings. */
export function resultFieldWords({
  fields,
  field,
  jsonPath,
}: {
  fields: ReadonlyArray<ResultFieldWords> | undefined;
  field: string;
  jsonPath?: string;
}): ResultFieldWords | undefined {
  return fields?.find((words) => words.field === field && words.jsonPath === jsonPath);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The stored collector entries of a run result, in stored order. */
export function storedCollectorEntries(
  run: unknown,
): Array<[string, Record<string, unknown>]> {
  if (!isRecord(run) || !isRecord(run.metadata)) return [];
  const collectors = run.metadata.collectors;
  if (!isRecord(collectors)) return [];
  return Object.entries(collectors).flatMap(([id, value]) =>
    isRecord(value) ? [[id, value] as [string, Record<string, unknown>]] : [],
  );
}

/** The name of a check item whose collector is not known. */
export const UNKNOWN_ITEM_LABEL = "Unknown check item";

/**
 * The distinguishing name of every check item: the collector's instance name,
 * else its label. Items that would still read alike are numbered in config
 * order ("Pattern occurrence #2"), so no two items of one run share a name.
 */
export function collectorItemLabels({
  entries,
  collectors,
}: {
  /** The run's items; `collectorId` (stored) names an item no info covers. */
  entries: ReadonlyArray<{ entryId: string; collectorId?: string }>;
  collectors: ReadonlyArray<EnvelopeCollectorInfo>;
}): Map<string, string> {
  const byId = new Map(collectors.map((info) => [info.entryId, info]));
  const base = entries.map(({ entryId }, position) => {
    const info = byId.get(entryId);
    // Never the raw collector id: a collector that is not installed (or not
    // known to this caller) is an unknown check item, numbered like any other.
    const name = info?.instanceLabel?.trim() || info?.label || UNKNOWN_ITEM_LABEL;
    // Config order when known, else the stored order after every known one.
    return { entryId, name, order: info?.order ?? 1_000_000 + position };
  });
  const groups = new Map<string, typeof base>();
  for (const item of base) {
    const group = groups.get(item.name) ?? [];
    group.push(item);
    groups.set(item.name, group);
  }
  const labels = new Map<string, string>();
  for (const [name, group] of groups) {
    if (group.length === 1) {
      labels.set(group[0]!.entryId, name);
      continue;
    }
    const ordered = group.toSorted(
      (a, b) => a.order - b.order || a.entryId.localeCompare(b.entryId),
    );
    for (const [index, item] of ordered.entries()) {
      labels.set(item.entryId, `${name} #${index + 1}`);
    }
  }
  return labels;
}

/**
 * The stored entries in the check's config order (`order` of each info), so
 * the tabs and items read in the order the check lists them. A stored entry
 * without a known position keeps its stored order after the known ones.
 */
export function orderedCollectorEntries({
  run,
  collectors,
}: {
  run: unknown;
  collectors: ReadonlyArray<EnvelopeCollectorInfo>;
}): Array<[string, Record<string, unknown>]> {
  const orderById = new Map(collectors.map((info) => [info.entryId, info.order]));
  const position = (entryId: string, index: number) =>
    orderById.get(entryId) ?? 1_000_000 + index;
  return storedCollectorEntries(run)
    .map((entry, index) => ({ entry, rank: position(entry[0], index) }))
    .toSorted((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
}

/** Entry id + stored collector id of each stored entry, for {@link collectorItemLabels}. */
export function itemEntries(
  entries: ReadonlyArray<[string, Record<string, unknown>]>,
): Array<{ entryId: string; collectorId?: string }> {
  return entries.map(([entryId, stored]) => ({
    entryId,
    ...(typeof stored._collectorId === "string" ? { collectorId: stored._collectorId } : {}),
  }));
}

// ─── Rules ──────────────────────────────────────────────────────────────────

/** The configured value with its JSON type restored (outcomes store text). */
function typedValue(outcome: AssertionOutcome): string | number | boolean | undefined {
  const { value, valueType } = outcome;
  if (value === undefined) return undefined;
  if (valueType === "number") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (valueType === "boolean") return value === "true" ? true : value === "false" ? false : value;
  return value;
}

/** The result field a rule reads (a `field.$` source reads `field`). */
function sourceFieldOf(field: string): string {
  return field.endsWith(".$") ? field.slice(0, -2) : field;
}

/**
 * A result key as a name, for a field no contract labels: `occurrenceCount`
 * -> "Occurrence count". In a key of several parts the first names the
 * collection, the rest whose value it is: `steps.check_out.statusCode` ->
 * "Check out: status code".
 */
export function resultFieldName(key: string): string {
  const segments = key.split(".").filter((segment) => segment.length > 0 && segment !== "$");
  const named = segments.length > 2 ? segments.slice(1) : segments;
  const words = named.map((segment) =>
    segment
      .replaceAll(/[_-]+/g, " ")
      .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .trim(),
  );
  const name = words.join(": ");
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : key;
}

const STORED_RULE = new RegExp(
  String.raw`^(?:Assertion failed:\s*)?(\w[\w.$]*) (${RuleOperatorSchema.options.join("|")})(?: (.*?))?(?:(?:, got | \(got )(.*?)\)?)?$`,
);

/**
 * The failure line older runs and problems saved ("Assertion failed: statusCode
 * equals 200 (got 503)") in the words of a rule: "Status code 503, expected
 * 200". Any other text comes back without the prefix, unchanged.
 */
export function storedRuleText({
  text,
  label,
}: {
  text: string;
  /** The field's name from its result contract; without one the key is read as words. */
  label?: (field: string) => string | undefined;
}): string {
  const plain = text.replace(/^Assertion failed:\s*/, "").trim();
  const match = STORED_RULE.exec(plain);
  const operator = RuleOperatorSchema.safeParse(match?.[2]);
  if (!match || !operator.success) return plain;
  const field = sourceFieldOf(match[1]!);
  const input = {
    label: label?.(field) ?? resultFieldName(field),
    operator: operator.data,
    ...(match[3] ? { value: match[3] } : {}),
  };
  const clause =
    match[4] === undefined
      ? `${ruleSubject(input)}: ${expectedPhrase(input)}`
      : ruleFailureClause({ ...input, actual: match[4] });
  return clause.charAt(0).toUpperCase() + clause.slice(1);
}

/** Which way a value moves away from what a size comparison asks for. */
const WORSE_WHEN: Partial<Record<RuleOperator, "higher" | "lower">> = {
  lessThan: "higher",
  lessThanOrEqual: "higher",
  greaterThan: "lower",
  greaterThanOrEqual: "lower",
};

interface RuleWords {
  /** The item's own words for the field, when its settings name it. */
  own?: ResultFieldWords;
  sentence: string;
  subject: string;
  clause: string;
  fieldLabel: string;
  symptom?: string;
  actual?: string;
  measured?: RunExplanationRule["measured"];
  expected?: string;
}

function ruleWords({
  outcome,
  operator,
  info,
}: {
  outcome: AssertionOutcome;
  operator: RuleOperator;
  info: EnvelopeCollectorInfo | undefined;
}): RuleWords {
  const field = sourceFieldOf(outcome.field);
  const own = resultFieldWords({
    fields: info?.fields,
    field,
    ...(outcome.jsonPath ? { jsonPath: outcome.jsonPath } : {}),
  });
  const contracted = info?.contract?.assertable.find((candidate) => candidate.field === field);
  const declared = own ? { label: own.label, unit: own.unit, symptom: contracted?.symptom } : contracted;
  const jsonPath = own ? own.path : outcome.jsonPath;
  const input = {
    label: declared?.label ?? resultFieldName(field),
    ...(jsonPath ? { jsonPath } : {}),
    operator,
    ...(outcome.value === undefined ? {} : { value: typedValue(outcome) }),
    ...(declared?.unit ? { unit: declared.unit } : {}),
    ...(outcome.match ? { match: outcome.match } : {}),
    ...(outcome.index === undefined ? {} : { index: outcome.index }),
  };
  const subject = ruleSubject(input);
  const numericActual =
    outcome.actual !== undefined && /^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(outcome.actual);
  const worseWhen = WORSE_WHEN[operator];
  const expected = expectedPhrase({
    operator,
    ...(outcome.value === undefined ? {} : { value: typedValue(outcome) }),
    ...(declared?.unit ? { unit: declared.unit } : {}),
  })
    .replace(/^expected\s*/, "")
    .trim();
  return {
    ...(own ? { own } : {}),
    sentence: ruleSentence(input),
    subject,
    clause: own?.failure?.text ?? ruleFailureClause({
      ...input,
      ...(outcome.actual === undefined ? {} : { actual: outcome.actual }),
      ...(outcome.reason ? { reason: outcome.reason } : {}),
    }),
    fieldLabel: own?.part
      ? `${own.part}: ${subject.charAt(0).toLowerCase()}${subject.slice(1)}`
      : subject.charAt(0).toUpperCase() + subject.slice(1),
    ...(declared?.symptom ? { symptom: declared.symptom } : {}),
    ...(outcome.actual === undefined
      ? {}
      : { actual: declared?.unit && numericActual ? `${outcome.actual} ${declared.unit}` : outcome.actual }),
    ...(numericActual && worseWhen
      ? {
          measured: {
            value: Number(outcome.actual),
            ...(declared?.unit ? { unit: declared.unit } : {}),
            worseWhen,
          },
        }
      : {}),
    ...(expected.length > 0 ? { expected } : {}),
  };
}

/** What one rule outcome says, after its item's name. */
function ruleStateText({
  state,
  words,
  message,
}: {
  state: RunExplanationRule["state"];
  words: RuleWords;
  message: string | undefined;
}): string {
  switch (state) {
    case "fail": {
      return words.clause;
    }
    case "error": {
      const detail = errorDetail(message);
      return `the rule on ${words.subject} could not run${detail ? ` (${detail})` : ""}`;
    }
    case "skipped": {
      return `${words.sentence} (skipped, the field was not present)`;
    }
    case "pass": {
      return words.sentence;
    }
  }
}

/** A stored "Rule cannot run: ..." message without its prefix. */
function errorDetail(message: string | undefined): string | undefined {
  return message?.replace(/^Rule cannot run:\s*/i, "").trim() || undefined;
}

const STATE_ORDER = { fail: 0, error: 1, pass: 2, skipped: 3 } as const;

/**
 * Explain a stored run. Tolerates every stored run version (pre-v2 outcomes
 * without ids or states, runs without a verdict record, entries of a
 * collector that is no longer installed).
 */
export function explainRun({
  run,
  collectors = [],
  target,
}: {
  /** The run's stored `result` (status, message, metadata). */
  run: unknown;
  collectors?: ReadonlyArray<EnvelopeCollectorInfo>;
  /** Where the check connects to: "orders-db:5432". */
  target?: string;
}): RunExplanation {
  const entries = orderedCollectorEntries({ run, collectors });
  const infoById = new Map(collectors.map((info) => [info.entryId, info]));
  const labels = collectorItemLabels({ entries: itemEntries(entries), collectors });

  const items: RunExplanationItem[] = [];
  const rules: RunExplanationRule[] = [];
  // Rules that count against the run (a harmless miss inside a passing
  // "Any of" group does not).
  const problems = new Set<RunExplanationRule>();
  // Of those, the ones that only sum up the others.
  const sums = new Set<RunExplanationRule>();
  /** The first item that could not complete, for the headline. */
  let failed: { name: string; why: string } | undefined;
  /** The saved failure line of an item whose rule outcomes were not saved. */
  let savedFailure: string | undefined;

  for (const [entryId, stored] of entries) {
    const info = infoById.get(entryId);
    const itemLabel = labels.get(entryId) ?? unknownName({ thing: "check item" });
    const collectorId =
      info?.collectorId ?? (typeof stored._collectorId === "string" ? stored._collectorId : undefined);
    const error = collectorErrorOf(stored) === undefined ? undefined : itemError({ info, stored });
    const failedPart = info?.error?.part;
    if (error !== undefined) {
      failed ??= {
        name: failedPart ? partName({ itemLabel, part: failedPart, entries }) : itemLabel,
        why: error,
      };
    }
    items.push({
      entryId,
      ...(collectorId ? { collectorId } : {}),
      label: itemLabel,
      ...(error ? { error: error.slice(0, 2000) } : {}),
      ...(error && failedPart ? { errorPart: failedPart } : {}),
      ...(info?.fields && info.fields.length > 0 ? { fields: [...info.fields] } : {}),
    });

    const verdict = CollectorVerdictRecordSchema.safeParse(stored._verdict);
    const decidedBy = new Set(verdict.success ? verdict.data.decidedBy : []);
    const groupById = new Map(
      (verdict.success ? verdict.data.groups : []).map((group) => [group.groupId, group]),
    );
    const legacyDecided =
      !verdict.success && typeof stored._assertionFailed === "string" && stored._assertionFailed.length > 0;
    let sawLegacyFailure = false;

    const outcomes = Array.isArray(stored._assertions) ? stored._assertions : [];
    if (outcomes.length === 0 && typeof stored._assertionFailed === "string") {
      const text = storedRuleText({
        text: stored._assertionFailed,
        label: (field) => info?.contract?.assertable.find((known) => known.field === field)?.label,
      });
      if (text) savedFailure ??= info ? `${itemLabel}: ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
    }
    for (const [index, candidate] of outcomes.entries()) {
      const parsed = AssertionOutcomeSchema.safeParse(candidate);
      if (!parsed.success) continue;
      const outcome = parsed.data;
      const operator = RuleOperatorSchema.safeParse(outcome.operator);
      if (!operator.success) continue;
      const state = outcome.state ?? (outcome.passed ? "pass" : "fail");
      const words = ruleWords({ outcome, operator: operator.data, info });
      const part = (state === "fail" ? words.own?.failure?.part : undefined) ?? words.own?.part;
      const where = part ? partName({ itemLabel, part, entries }) : itemLabel;
      const group = outcome.groupId ? groupById.get(outcome.groupId) : undefined;

      // A member of a deciding "None of" group counts against the run when it
      // HELD; any other member when it failed.
      const offending = group?.mode === "none" ? state === "pass" : state === "fail" || state === "error";
      let deciding =
        (outcome.ruleId !== undefined && decidedBy.has(outcome.ruleId)) ||
        (group !== undefined && decidedBy.has(group.groupId) && offending);
      if (legacyDecided && !sawLegacyFailure && state === "fail") {
        deciding = true;
        sawLegacyFailure = true;
      }

      const text =
        group?.mode === "none" && state === "pass"
          ? `${where}: ${words.sentence}${outcome.actual === undefined ? "" : ` (got ${outcome.actual})`}, but ${group.label ? `“${group.label}”` : "a None of group"} allows none of its rules to hold`
          : `${where}: ${ruleStateText({ state, words, message: outcome.message })}`;

      const explained: RunExplanationRule = {
        ruleId: outcome.ruleId ?? `${entryId}#${index}`,
        key: outcome.key,
        itemId: entryId,
        itemLabel,
        where,
        state,
        deciding,
        rule: words.sentence,
        text,
        field: sourceFieldOf(outcome.field),
        fieldLabel: words.fieldLabel,
        ...(words.symptom ? { symptom: words.symptom } : {}),
        ...(words.actual ? { actual: words.actual } : {}),
        // Inside a "None of" group the rule must NOT hold, so its direction says nothing.
        ...(words.measured && group?.mode !== "none" ? { measured: words.measured } : {}),
        ...(words.expected ? { expected: words.expected } : {}),
        failing: false,
      };
      rules.push(explained);
      if (deciding || (offending && (group === undefined || group.state !== "pass"))) {
        problems.add(explained);
        if (words.own?.sumsUp) sums.add(explained);
        explained.failing = true;
      }
    }
  }

  const ordered = rules.toSorted(
    (a, b) => Number(b.deciding) - Number(a.deciding) || STATE_ORDER[a.state] - STATE_ORDER[b.state],
  );
  const named = new Set(
    ordered.filter((rule) => problems.has(rule) && !sums.has(rule)).map((rule) => rule.itemId),
  );
  const headline = headlineOf({
    run,
    failed,
    target,
    problems: [
      ...ordered
        .filter((rule) => problems.has(rule) && !(sums.has(rule) && named.has(rule.itemId)))
        .map((rule) => rule.text),
      ...(problems.size === 0 && savedFailure ? [savedFailure] : []),
    ],
  });
  return {
    ...(headline ? { headline } : {}),
    ...(target ? { target } : {}),
    items,
    rules: ordered,
  };
}

/** Why an item could not complete, with the part of it that failed. */
export function itemErrorText(item: Pick<RunExplanationItem, "error" | "errorPart">): string {
  return [item.errorPart, item.error].filter(Boolean).join(": ");
}

/** The part of an item; with several items also whose part it is. */
function partName({
  itemLabel,
  part,
  entries,
}: {
  itemLabel: string;
  part: string;
  entries: ReadonlyArray<unknown>;
}): string {
  return entries.length > 1 ? `${itemLabel}, ${part}` : part;
}

/** Why an item could not complete, in plain words. */
function itemError({
  info,
  stored,
}: {
  info: EnvelopeCollectorInfo | undefined;
  stored: Record<string, unknown>;
}): string {
  const raw = info?.error?.text ?? collectorErrorOf(stored);
  const record = TransportRecordSchema.safeParse(stored._transport);
  return (
    transportCause({
      message: raw,
      ...(record.success && record.data.code ? { code: record.data.code } : {}),
    }) ??
    raw ??
    ""
  );
}

/** Stored run messages that say no more than the status next to them. */
const MESSAGE_WITHOUT_REASON = /^(?:check failed|failed|unhealthy|degraded)[.:]?$/i;

/** What a failed run says when nothing about it was saved. */
export const REASON_NOT_SAVED = "This run failed, but the reason was not saved. Run it again to see why.";

function headlineOf({
  run,
  failed,
  problems,
  target,
}: {
  run: unknown;
  /** The first item that could not complete, and why. */
  failed: { name: string; why: string } | undefined;
  /** What counts against the run, deciding first. */
  problems: ReadonlyArray<string>;
  target: string | undefined;
}): string | undefined {
  const record = isRecord(run) ? run : {};
  const status = record.status;
  if (status === "healthy") return undefined;
  const metadata = isRecord(record.metadata) ? record.metadata : {};
  const message = typeof record.message === "string" ? record.message : undefined;
  const runError = typeof metadata.error === "string" ? metadata.error : undefined;

  // The probe could not complete: the item that failed, or the run's error.
  if (failed) return clip(`${failed.name} could not complete${failed.why ? `: ${failed.why}` : ""}`);
  if (isRecord(metadata.transport) || metadata.connected === false) {
    const transport = TransportRecordSchema.safeParse(metadata.transport);
    const why = transportSentence({
      record: transport.success ? transport.data : undefined,
      message: runError ?? withoutPrefix(message),
      target,
    });
    return why ? clip(why) : REASON_NOT_SAVED;
  }

  const first = problems[0];
  if (first) {
    const more = problems.length - 1;
    return clip(more > 0 ? `${first} (and ${more} more failing rule${more === 1 ? "" : "s"})` : first);
  }
  const why = withoutPrefix(message) ?? runError;
  return why ? clip(why) : REASON_NOT_SAVED;
}

/** The stored message without "Check failed:" in front; `undefined` when nothing is left. */
function withoutPrefix(message: string | undefined): string | undefined {
  const text = message?.trim();
  if (!text || MESSAGE_WITHOUT_REASON.test(text)) return undefined;
  return text.replace(/^check failed:\s*/i, "") || undefined;
}

function clip(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 2000 ? `${oneLine.slice(0, 1999)}…` : oneLine;
}
