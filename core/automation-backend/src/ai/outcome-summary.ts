/**
 * Plain-language sentences for the outcome triggers and conditions of a
 * drafted automation, for the propose / update confirm card:
 *
 *   "When any system in group Payments (Production, 14 systems) becomes
 *    unhealthy for 5 min."
 *
 * Names and counts come from `previewTarget` called with the USER-scoped
 * client, so the card shows only names the user can see (others are counted).
 */
import type { RpcClient } from "@checkstack/backend-api";
import {
  AutomationApi,
  durationToMs,
  isSubjectTarget,
  type AutomationDefinition,
  type Duration,
  type OutcomeInfo,
  type PreviewTargetResult,
  type Target,
  type TargetDimension,
} from "@checkstack/automation-common";
import { computeFieldDiff, type AiFieldDiff } from "@checkstack/ai-common";
import { formatDuration, unknownName } from "@checkstack/common";

const NOUN: Record<TargetDimension, { one: string; many: string }> = {
  systems: { one: "system", many: "systems" },
  groups: { one: "group", many: "groups" },
  environments: { one: "environment", many: "environments" },
  teams: { one: "team", many: "teams" },
};

/** "5 minutes", "30 seconds", "2 hours" (the shared words style), or the template text. */
function describeDuration(duration: Duration): string {
  const ms = durationToMs(duration);
  if (ms === null) return "template" in duration ? duration.template : "";
  return formatDuration({ ms });
}

type Dimensions = PreviewTargetResult["dimensions"];

function namedList(part: Dimensions[number]): string {
  const names = new Map((part.names ?? []).map((n) => [n.id, n.name]));
  const named = part.ids.flatMap((id) => {
    const name = names.get(id);
    return name ? [name] : [];
  });
  const unnamed = part.ids.length - named.length;
  const list = [
    ...named,
    ...(unnamed > 0 ? [`${unnamed} other${unnamed === 1 ? "" : "s"}`] : []),
  ].join(", ");
  const noun = part.ids.length === 1 ? NOUN[part.dimension].one : NOUN[part.dimension].many;
  return `${noun} ${list}`;
}

/**
 * "group Payments (Production, 14 systems), except system Legacy": the
 * include parts, the environment scope and the count in parentheses, then
 * the exclusions.
 */
export function describeTarget({
  dimensions,
  systemCount,
  hiddenCount,
}: {
  dimensions: Dimensions;
  systemCount: number;
  hiddenCount: number;
}): string {
  const include = dimensions.filter((d) => d.role === "include").map((d) => namedList(d));
  const scope = dimensions.filter((d) => d.role === "scope");
  const exclude = dimensions.filter((d) => d.role === "exclude").map((d) => namedList(d));
  const scopeNames = scope.flatMap((d) => {
    const names = new Map((d.names ?? []).map((n) => [n.id, n.name]));
    return d.ids.map((id) => names.get(id) ?? "an environment you cannot see");
  });
  const count = `${systemCount} ${systemCount === 1 ? "system" : "systems"}${hiddenCount > 0 ? `, ${hiddenCount} hidden from you` : ""}`;
  const head =
    include.length > 0
      ? include.join(" or ")
      : scope.length > 0
        ? scope.map((d) => namedList(d)).join(" or ")
        : "the target";
  const parenthesis =
    include.length > 0 && scopeNames.length > 0
      ? `(${scopeNames.join(", ")}, ${count})`
      : `(${count})`;
  return `${head} ${parenthesis}${exclude.length > 0 ? `, except ${exclude.join(" and ")}` : ""}`;
}

/** "goes down" from "System goes down"; else the quoted label. */
function predicate(label: string): string {
  // `\S` after the run keeps the two quantifiers disjoint (no polynomial
  // backtracking); a trimmed label never ends in whitespace, so it is the same
  // match as `\s+(.+)`.
  const match = /^system\s+(\S.*)$/i.exec(label.trim());
  return match ? match[1]! : `has "${label}"`;
}

const QUANTIFIER: Record<"each" | "first" | "all", string> = {
  each: "any system in",
  first: "the first system in",
  all: "every system in",
};

/** One outcome trigger as a sentence. */
export function outcomeTriggerSentence({
  label,
  behavior,
  targetText,
  forDuration,
}: {
  label: string;
  behavior: "each" | "first" | "all";
  targetText: string;
  forDuration?: Duration;
}): string {
  const verb = predicate(label);
  const after =
    behavior === "all" ? verb.replace(/^becomes /, "become ").replace(/^recovers$/, "recover") : verb;
  return `When ${QUANTIFIER[behavior]} ${targetText} ${after}${forDuration === undefined ? "" : ` for ${describeDuration(forDuration)}`}`;
}

/** One outcome condition as a sentence. */
export function outcomeConditionSentence({
  conditionLabel,
  match,
  negated,
  targetText,
}: {
  conditionLabel: string;
  match: "any" | "all";
  negated: boolean;
  targetText: string;
}): string {
  const who = match === "all" ? "every system in" : negated ? "no system in" : "any system in";
  const verb = predicate(conditionLabel).replace(/^is /, negated && match === "all" ? "is not " : "is ");
  return `Only if ${negated && match === "all" ? "not " : ""}${who} ${targetText} ${verb}`;
}

/**
 * An outcome condition on this run's system as a sentence, e.g. "Only if
 * none of this run's systems is in maintenance (with no system: the
 * condition fails)".
 */
export function subjectConditionSentence({
  conditionLabel,
  match,
  negated,
  ifNoSubject,
}: {
  conditionLabel: string;
  match: "any" | "all";
  negated: boolean;
  ifNoSubject: "pass" | "fail" | "stop";
}): string {
  const who = negated
    ? match === "all"
      ? "not all of this run's systems"
      : "none of this run's systems"
    : match === "all"
      ? "all of this run's systems"
      : "any of this run's systems";
  const verb = predicate(conditionLabel);
  const noSystem =
    ifNoSubject === "stop"
      ? "the run stops"
      : ifNoSubject === "pass"
        ? "the outcome counts as holding"
        : "the outcome counts as not holding";
  return `Only if ${who} ${verb} (if the run has no system, ${noSystem})`;
}

/** The target as the user sees it, or the raw ids when the preview fails. */
async function targetText({
  client,
  target,
  outcomeId,
}: {
  client: {
    previewTarget: (input: { target: Target; outcomeId?: string }) => Promise<PreviewTargetResult>;
  };
  target: Target;
  outcomeId: string;
}): Promise<string> {
  try {
    const preview = await client.previewTarget({ target, outcomeId });
    return describeTarget(preview);
  } catch {
    return JSON.stringify(target);
  }
}

/**
 * Sentences for every outcome trigger and top-level outcome condition of a
 * definition (others are skipped). Never throws: a failed read falls back to
 * the ids.
 */
export async function describeOutcomes({
  definition,
  rpcClient,
}: {
  definition: AutomationDefinition;
  rpcClient: RpcClient;
}): Promise<string[]> {
  const hasOutcome =
    definition.triggers.some((t) => t.target !== undefined) ||
    definition.conditions.some((c) => typeof c === "object" && c !== null && ("outcome" in c || "not" in c));
  if (!hasOutcome) return [];
  const client = rpcClient.forPlugin(AutomationApi);
  let outcomes: OutcomeInfo[] = [];
  try {
    const listed = await client.listOutcomes();
    outcomes = listed.items;
  } catch {
    outcomes = [];
  }
  const byId = new Map(outcomes.map((o) => [o.qualifiedId, o]));
  const sentences: string[] = [];
  for (const trigger of definition.triggers) {
    if (!trigger.target) continue;
    const outcome = byId.get(trigger.event);
    sentences.push(
      outcomeTriggerSentence({
        label: outcome?.label ?? trigger.event,
        behavior: trigger.behavior ?? "each",
        targetText: await targetText({ client, target: trigger.target, outcomeId: trigger.event }),
        forDuration: trigger.for,
      }) + ".",
    );
  }
  for (const condition of definition.conditions) {
    if (typeof condition !== "object" || condition === null) continue;
    const negated = "not" in condition;
    const inner = negated ? condition.not : condition;
    if (typeof inner !== "object" || inner === null || !("outcome" in inner)) continue;
    const body = inner.outcome;
    const outcome = byId.get(body.id);
    if (isSubjectTarget(body.target)) {
      sentences.push(
        subjectConditionSentence({
          conditionLabel: outcome?.conditionLabel ?? unknownName({ thing: "outcome" }),
          match: body.match ?? "any",
          negated,
          ifNoSubject: body.ifNoSubject ?? "fail",
        }) + ".",
      );
      continue;
    }
    sentences.push(
      outcomeConditionSentence({
        conditionLabel: outcome?.conditionLabel ?? unknownName({ thing: "outcome" }),
        match: body.match ?? "any",
        negated,
        targetText: await targetText({ client, target: body.target, outcomeId: body.id }),
      }) + ".",
    );
  }
  return sentences;
}

/**
 * Fine-grained before -> after entries for the target and behavior of each
 * trigger (the whole `definition` diff shows the trigger list as one value,
 * which hides a one-group change in a target).
 */
export function triggerTargetDiff({
  before,
  after,
}: {
  before: AutomationDefinition | undefined;
  after: AutomationDefinition;
}): AiFieldDiff[] {
  const shape = (definition: AutomationDefinition | undefined, count: number) => {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < count; i++) {
      const trigger = definition?.triggers[i];
      out[`triggers[${i}]`] = {
        target: trigger?.target,
        behavior: trigger?.target === undefined ? undefined : (trigger.behavior ?? "each"),
      };
    }
    return out;
  };
  const count = Math.max(before?.triggers.length ?? 0, after.triggers.length);
  return computeFieldDiff({
    before: { definition: shape(before, count) },
    after: { definition: shape(after, count) },
  });
}
