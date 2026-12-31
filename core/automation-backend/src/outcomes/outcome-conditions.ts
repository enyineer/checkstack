/**
 * Outcome CONDITIONS: "System is in maintenance" for the systems in group
 * payments, `any` or `all` of them, optionally for at least a duration.
 *
 * Conditions are evaluated synchronously over a pre-resolved scope (the
 * template engine has no async calls), so an outcome condition is read in
 * two halves:
 *
 *   1. Async pre-resolution (`resolveOutcomeSnapshots`, called through
 *      `enrichScopeWithOutcomes` in `dispatch/state-scope.ts` wherever the
 *      other enrichers run): resolve the target with the run-as reader,
 *      enumerate the outcome's instances inside it, batch-read their DURABLE
 *      state through the entity registry (chunks of 200), compute per member
 *      whether the outcome holds (and since when, when a `for` needs it), and
 *      fold a compact snapshot into `scope.outcomes[<key>]`.
 *   2. Sync verdict (`inspectOutcomeCondition` in
 *      `outcome-condition-inspect.ts`): `any` / `all` over the snapshot,
 *      honoring `for`. The evaluator and the explainer both call it.
 *
 * State and scale: nothing here is cached or kept in process memory. Every
 * resolution reads through the target providers and each entity kind's
 * durable `read` accessor, so a read returns the same answer on every pod.
 * The snapshot lives only in the run's scope (persisted with the run state
 * like `health.*`), and is re-resolved at run start, resume, every
 * trigger-gate check and every `wait_until` re-evaluation.
 */
import { createHash } from "node:crypto";
import type { Logger } from "@checkstack/common";
import { countLabel, extractErrorMessage, resolveText, unknownName } from "@checkstack/common";
import {
  isSubjectTarget,
  type ActionInput,
  type AutomationDefinition,
  type ConditionInput,
  type OutcomeCondition,
  type RunSubject,
  type Target,
} from "@checkstack/automation-common";
import type { EntityKindResolver } from "../dispatch/state-scope";
import type { OutcomeRegistry } from "./outcome-registry";
import type { OutcomeEntityState, RegisteredOutcome, StateOutcomeSpec, TargetReader } from "@checkstack/automation-backend-api";
import {
  namesById,
  resolveTarget,
  summarizeTargetPart,
  type TargetProviderLookup,
} from "./target-resolver";

/** Scope root the snapshots are folded under: `scope.outcomes[<key>]`. */
export const OUTCOME_SCOPE_ROOT = "outcomes";

/** Instances one outcome condition may read; above it the condition fails closed. */
export const MAX_OUTCOME_CONDITION_INSTANCES = 500;
/** Entity states read per `read` call. */
export const OUTCOME_READ_CHUNK = 200;
/** Members listed by name in a snapshot (and an explanation). */
export const MAX_LISTED_MEMBERS = 10;
/** Concurrent `heldSince` lookups. */
const HELD_SINCE_CONCURRENCY = 50;
/** A member's state is shown at most this long. */
const MAX_STATE_CHARS = 200;

/** The registries an outcome condition reads through. */
export interface OutcomeConditionDeps {
  outcomes: Pick<OutcomeRegistry, "getOutcome">;
  targets: TargetProviderLookup;
}

/** One outcome condition's body (`condition.outcome`). */
export type OutcomeConditionBody = OutcomeCondition["outcome"];

/** A member listed by name in a snapshot. */
export interface OutcomeMemberSummary {
  /** Entity instance id, e.g. `sys-1` or `sys-1::env-prod`. */
  id: string;
  /** System name(s) the instance is about, when the reader may see them. */
  name?: string;
  /** The instance's state, shortened, for "why it does not hold". */
  state?: string;
  /** Seconds it had held at `evaluatedAt`; absent when unknown. */
  heldSeconds?: number;
}

/**
 * What one outcome condition read, as folded into `scope.outcomes[<key>]`.
 * Compact on purpose: it is persisted with the run's scope and copied into a
 * failed condition step's read record.
 */
export interface OutcomeConditionSnapshot {
  outcomeId: string;
  /** Condition label, e.g. "System is in maintenance". */
  label: string;
  /** ISO instant the state was read. */
  evaluatedAt: string;
  /** Set when the condition could not be evaluated; the verdict then throws. */
  error?: string;
  /** Readable members (instances with a state) the verdict is over. */
  total: number;
  /** Members for which the outcome holds now (ignoring `for`). */
  holdingCount: number;
  /**
   * Seconds each holding member had held at `evaluatedAt`, sorted from the
   * longest. Present only when a condition with this key has `for`.
   * Holding members whose start is unknown are left out (and never satisfy
   * a `for`); see `sinceUnknownCount`.
   */
  heldSeconds?: number[];
  sinceUnknownCount?: number;
  /** The first members that do not hold, by name. */
  notHolding: OutcomeMemberSummary[];
  notHoldingCount: number;
  /** With `for`: the holding members that held the shortest, by name. */
  shortestHolding?: OutcomeMemberSummary[];
  /** Systems the target matched that the run-as principal can read. */
  systemCount: number;
  /** Systems the target matched that the run-as principal cannot read. */
  hiddenSystemCount: number;
  /** Instances of the outcome's entity kind inside the readable systems. */
  instanceCount: number;
  /** Instances without a readable state (not counted). */
  missingCount: number;
  /** One sentence per target part: where the members come from. */
  membership: string[];
  /** Non-fatal target problems (e.g. an unknown group id). */
  issues: string[];
  /**
   * Set for a `{ subject: true }` target when the run is about no system:
   * the verdict then comes from the condition's `ifNoSubject` (default
   * fail), never from the empty member set.
   */
  noSubject?: boolean;
  /** For a `{ subject: true }` target: the run's systems it resolved to. */
  subjectSystemIds?: string[];
}

// ─── Keys ─────────────────────────────────────────────────────────────────

/** Recursively key-sorted JSON, so equal conditions get equal keys. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** A selection with its id lists sorted and de-duplicated. */
function sortIds(
  selection: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!selection) return;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(selection)) {
    out[key] = Array.isArray(value)
      ? [...new Set(value.map(String))].toSorted()
      : value;
  }
  return out;
}

/** A target with its id lists sorted and de-duplicated (order is meaningless). */
function normalizeTarget(target: OutcomeConditionBody["target"]): unknown {
  const { exclude, ...include } = target;
  return { ...sortIds(include), exclude: sortIds(exclude) };
}

/**
 * Stable scope key of an outcome condition: the same outcome, target and
 * parameters read the same state, so they share one snapshot. `match`,
 * `for` and `ifNoSubject` are applied at evaluation and are not part of the
 * key. A `{ subject: true }` target's key includes the RESOLVED subject
 * systems, so a snapshot read for one subject is never reused for another
 * (another run, or after a `set_subject` step).
 */
export function outcomeConditionKey(
  body: OutcomeConditionBody,
  { subject }: { subject?: RunSubject } = {},
): string {
  const canonical = canonicalJson({
    id: body.id,
    target: normalizeTarget(body.target),
    config: body.config ?? {},
    ...(isSubjectTarget(body.target)
      ? { subject: [...new Set(subject?.systems)].toSorted() }
      : {}),
  });
  return `o_${createHash("sha256").update(canonical).digest("hex").slice(0, 16)}`;
}

// ─── Walking a definition ──────────────────────────────────────────────────

/** An outcome condition found in a definition, with its path. */
export interface LocatedOutcomeCondition {
  body: OutcomeConditionBody;
  path: Array<string | number>;
}

/** A condition that is no and / or / not, with its path. */
export interface LocatedCondition {
  condition: ConditionInput;
  path: Array<string | number>;
}

function conditionLeavesIn({ condition, path }: LocatedCondition): LocatedCondition[] {
  if (typeof condition === "string") return [{ condition, path }];
  if ("and" in condition) {
    return condition.and.flatMap((child, i) =>
      conditionLeavesIn({ condition: child, path: [...path, "and", i] }),
    );
  }
  if ("or" in condition) {
    return condition.or.flatMap((child, i) =>
      conditionLeavesIn({ condition: child, path: [...path, "or", i] }),
    );
  }
  if ("not" in condition) {
    return conditionLeavesIn({ condition: condition.not, path: [...path, "not"] });
  }
  return [{ condition, path }];
}

/** Every outcome condition inside one condition (through and / or / not). */
export function outcomeConditionsIn(
  condition: ConditionInput,
  path: Array<string | number> = [],
): LocatedOutcomeCondition[] {
  return conditionLeavesIn({ condition, path }).flatMap((leaf) =>
    typeof leaf.condition !== "string" && "outcome" in leaf.condition
      ? [{ body: leaf.condition.outcome, path: [...leaf.path, "outcome"] }]
      : [],
  );
}

function conditionsInActions(
  actions: ReadonlyArray<ActionInput>,
  basePath: Array<string | number>,
): LocatedCondition[] {
  return actions.flatMap((action, i): LocatedCondition[] => {
    const path = [...basePath, i];
    if ("choose" in action) {
      return [
        ...action.choose.flatMap((branch, b) => [
          ...conditionLeavesIn({
            condition: branch.when,
            path: [...path, "choose", b, "when"],
          }),
          ...conditionsInActions(branch.sequence, [...path, "choose", b, "sequence"]),
        ]),
        ...conditionsInActions(action.else ?? [], [...path, "else"]),
      ];
    }
    if ("condition" in action) {
      return conditionLeavesIn({
        condition: action.condition,
        path: [...path, "condition"],
      });
    }
    if ("wait_until" in action) {
      return conditionLeavesIn({
        condition: action.wait_until.condition,
        path: [...path, "wait_until", "condition"],
      });
    }
    if ("repeat" in action) {
      return conditionsInActions(action.repeat.sequence, [...path, "repeat", "sequence"]);
    }
    if ("parallel" in action) {
      return conditionsInActions(action.parallel, [...path, "parallel"]);
    }
    if ("sequence" in action) {
      return conditionsInActions(action.sequence, [...path, "sequence"]);
    }
    return [];
  });
}

/**
 * Every condition reachable in a definition, and / or / not taken apart: the
 * top-level conditions and every condition in the action tree (choose.when,
 * condition steps, wait_until, and inside repeat / parallel / sequence / else).
 */
export function collectConditions(
  definition: Pick<AutomationDefinition, "conditions" | "actions">,
): LocatedCondition[] {
  return [
    ...definition.conditions.flatMap((condition, i) =>
      conditionLeavesIn({ condition, path: ["conditions", i] }),
    ),
    ...conditionsInActions(definition.actions, ["actions"]),
  ];
}

/** Every outcome condition among {@link collectConditions}. */
export function collectOutcomeConditions(
  definition: Pick<AutomationDefinition, "conditions" | "actions">,
): LocatedOutcomeCondition[] {
  return collectConditions(definition).flatMap(({ condition, path }) =>
    outcomeConditionsIn(condition, path),
  );
}

// ─── Resolution ────────────────────────────────────────────────────────────

/** A registered outcome usable as a condition, or why it is not. */
export function conditionOutcomeOf({
  outcomes,
  outcomeId,
}: {
  outcomes: Pick<OutcomeRegistry, "getOutcome">;
  outcomeId: string;
}):
  | { outcome: RegisteredOutcome & StateOutcomeSpec; label: string }
  | { problem: string } {
  const outcome = outcomes.getOutcome(outcomeId);
  if (!outcome) {
    return {
      problem: `Unknown outcome "${outcomeId}". It may come from a plugin that is not installed; pick an outcome from the list.`,
    };
  }
  if (outcome.shape !== "state" || outcome.conditionLabel === undefined) {
    return {
      problem: `"${resolveText(outcome.label)}" can only be used as a trigger, not as a condition. Pick an outcome that has a condition, e.g. one that says what is true now.`,
    };
  }
  return { outcome, label: resolveText(outcome.conditionLabel) };
}

function failedSnapshot({
  body,
  label,
  evaluatedAt,
  error,
}: {
  body: OutcomeConditionBody;
  label?: string;
  evaluatedAt: Date;
  error: string;
}): OutcomeConditionSnapshot {
  return {
    outcomeId: body.id,
    label: label ?? unknownName({ thing: "outcome" }),
    evaluatedAt: evaluatedAt.toISOString(),
    error,
    total: 0,
    holdingCount: 0,
    notHolding: [],
    notHoldingCount: 0,
    systemCount: 0,
    hiddenSystemCount: 0,
    instanceCount: 0,
    missingCount: 0,
    membership: [],
    issues: [],
  };
}

/** The status word of a state ("unhealthy"), when it has one. Never raw data. */
export function stateWord(state: string | undefined): string | undefined {
  return /^\{.*"status":"([^"]+)"/.exec(state ?? "")?.[1];
}

function shortState(state: OutcomeEntityState): string {
  let text: string;
  try {
    text = JSON.stringify(state) ?? String(state);
  } catch {
    text = String(state);
  }
  return text.length > MAX_STATE_CHARS ? `${text.slice(0, MAX_STATE_CHARS)}...` : text;
}

async function readStates({
  resolver,
  ids,
}: {
  resolver: EntityKindResolver;
  ids: ReadonlyArray<string>;
}): Promise<Map<string, OutcomeEntityState>> {
  const states = new Map<string, OutcomeEntityState>();
  for (let i = 0; i < ids.length; i += OUTCOME_READ_CHUNK) {
    const chunk = ids.slice(i, i + OUTCOME_READ_CHUNK);
    const resolved = await resolver(chunk);
    for (const id of chunk) {
      const state = resolved[id];
      if (state) states.set(id, state);
    }
  }
  return states;
}

async function heldSecondsOf({
  outcome,
  members,
  params,
  evaluatedAt,
}: {
  outcome: StateOutcomeSpec;
  members: ReadonlyArray<{ id: string; state: OutcomeEntityState }>;
  params: unknown;
  evaluatedAt: Date;
}): Promise<Map<string, number | undefined>> {
  const result = new Map<string, number | undefined>();
  const heldSince = outcome.heldSince;
  if (!heldSince) return result;
  for (let i = 0; i < members.length; i += HELD_SINCE_CONCURRENCY) {
    const chunk = members.slice(i, i + HELD_SINCE_CONCURRENCY);
    const sinces = await Promise.all(
      chunk.map(({ id, state }) => heldSince({ entityId: id, state, params })),
    );
    for (const [j, member] of chunk.entries()) {
      const since = sinces[j];
      result.set(
        member.id,
        since === undefined
          ? undefined
          : Math.max(0, Math.floor((evaluatedAt.getTime() - since.getTime()) / 1000)),
      );
    }
  }
  return result;
}

/**
 * Names of the members' systems (and target part ids), as the reader may see
 * them. Fail-open: a provider error only costs the names.
 */
async function describeNames({
  targets,
  reader,
  idsByDimension,
  logger,
}: {
  targets: TargetProviderLookup;
  reader: TargetReader;
  idsByDimension: Map<string, Set<string>>;
  logger: Logger;
}): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  await Promise.all(
    [...idsByDimension.entries()].map(async ([dimension, ids]) => {
      const provider = targets.getProvider(
        dimension as Parameters<TargetProviderLookup["getProvider"]>[0],
      );
      if (!provider || ids.size === 0) return;
      try {
        const options = await provider.describe({ ids: [...ids], reader });
        for (const [id, name] of namesById(options)) names.set(`${dimension}:${id}`, name);
      } catch (error) {
        logger.debug(
          `outcome condition: could not name ${dimension}: ${extractErrorMessage(error)}`,
        );
      }
    }),
  );
  return names;
}

/**
 * The concrete target a condition reads for one run: a `{ subject: true }`
 * target becomes the run's subject systems (keeping `environments` as a
 * scope and `exclude`); any other target is returned unchanged. Undefined
 * when the target is a subject target and the run is about no system.
 */
export function targetForRun({
  target,
  subject,
}: {
  target: Target;
  subject: RunSubject;
}): Target | undefined {
  if (!isSubjectTarget(target)) return target;
  if (subject.systems.length === 0) return undefined;
  const { subject: _subject, systems: _systems, groups: _groups, teams: _teams, ...rest } =
    target;
  return { ...rest, systems: [...subject.systems] };
}

/**
 * Resolve ONE outcome condition into its snapshot. Never throws: anything
 * that prevents a verdict is recorded as `error`, which the sync evaluator
 * turns into a thrown error (fail closed, never a guessed verdict).
 */
export async function resolveOutcomeSnapshot({
  body,
  needSince,
  deps,
  reader,
  entityResolverFor,
  logger,
  subject = { systems: [] },
  now = new Date(),
}: {
  body: OutcomeConditionBody;
  /** A condition with this key has `for`: read since when members hold. */
  needSince: boolean;
  /** The run's subject, for a `{ subject: true }` target. */
  subject?: RunSubject;
  deps: OutcomeConditionDeps;
  /** The automation's run-as principal; absent = nothing is readable. */
  reader: TargetReader | undefined;
  entityResolverFor: ((kind: string) => EntityKindResolver | undefined) | undefined;
  logger: Logger;
  now?: Date;
}): Promise<OutcomeConditionSnapshot> {
  const usable = conditionOutcomeOf({ outcomes: deps.outcomes, outcomeId: body.id });
  if ("problem" in usable) {
    return failedSnapshot({ body, evaluatedAt: now, error: usable.problem });
  }
  const { outcome, label } = usable;
  const fail = (error: string) =>
    failedSnapshot({ body, label, evaluatedAt: now, error });

  if (!outcome.instancesFor) {
    return fail(`"${label}" cannot be used as a condition: its plugin does not list the instances of a target.`);
  }
  if (needSince && !outcome.heldSince) {
    return fail(`"${label}" does not know since when it holds, so "for" cannot be checked. Remove "for" from this condition.`);
  }
  if (!reader) {
    return fail(
      "The automation has no run-as service account, so the targeted systems cannot be read. Assign a service account to the automation.",
    );
  }
  const resolver = entityResolverFor?.(outcome.entityKind);
  if (!resolver) {
    return fail(`The state of "${outcome.entityKind}" cannot be read on this instance.`);
  }

  const runTarget = targetForRun({ target: body.target, subject });
  if (!runTarget) {
    // Explicit, never a quiet empty set: the verdict comes from the
    // condition's `ifNoSubject` (see `inspectOutcomeCondition`).
    return {
      ...failedSnapshot({ body, label, evaluatedAt: now, error: "" }),
      error: undefined,
      noSubject: true,
      subjectSystemIds: [],
      membership: ["This run has no system."],
    };
  }

  try {
    const params = outcome.params
      ? await outcome.params.parseAssumingV1(body.config ?? {})
      : (body.config ?? {});

    const resolved = await resolveTarget({
      target: runTarget,
      providers: deps.targets,
      allowedDimensions: outcome.targetDimensions,
      outcomeLabel: label,
      reader,
    });
    const fatal = resolved.parts.filter((part) => !part.applied);
    if (fatal.length > 0) {
      return fail(
        resolved.issues
          .filter((issue) => !issue.message.startsWith("Unknown "))
          .map((issue) => issue.message)
          .join(" ") || "The target uses a dimension that cannot be resolved.",
      );
    }

    const instanceIds =
      resolved.systemIds.length === 0
        ? []
        : await outcome.instancesFor({
            systemIds: resolved.systemIds,
            environmentIds: resolved.environmentScope.include,
            excludeEnvironmentIds: resolved.environmentScope.exclude,
          });
    const uniqueInstances = [...new Set(instanceIds)];
    if (uniqueInstances.length > MAX_OUTCOME_CONDITION_INSTANCES) {
      return fail(
        `The target covers ${countLabel({ count: uniqueInstances.length, singular: "item" })}, more than the ${MAX_OUTCOME_CONDITION_INSTANCES} a condition may read. Narrow the target.`,
      );
    }

    const states = await readStates({ resolver, ids: uniqueInstances });
    const holding: Array<{ id: string; state: OutcomeEntityState }> = [];
    const notHolding: Array<{ id: string; state: OutcomeEntityState }> = [];
    for (const id of uniqueInstances) {
      const state = states.get(id);
      if (!state) continue;
      if (outcome.holds({ state, params })) holding.push({ id, state });
      else notHolding.push({ id, state });
    }

    let heldSeconds: number[] | undefined;
    let sinceUnknownCount: number | undefined;
    let shortest: Array<{ id: string; state: OutcomeEntityState; held?: number }> = [];
    if (needSince) {
      const held = await heldSecondsOf({ outcome, members: holding, params, evaluatedAt: now });
      const known = holding.flatMap((m) => {
        const seconds = held.get(m.id);
        return seconds === undefined ? [] : [seconds];
      });
      heldSeconds = known.toSorted((a, b) => b - a);
      sinceUnknownCount = holding.length - known.length;
      // Unknown first (they never satisfy `for`), then the shortest held.
      shortest = holding
        .map((m) => ({ ...m, held: held.get(m.id) }))
        .toSorted((a, b) => (a.held ?? -1) - (b.held ?? -1))
        .slice(0, MAX_LISTED_MEMBERS);
    }
    const listedNotHolding = notHolding.slice(0, MAX_LISTED_MEMBERS);

    // Names: the systems of the listed members, and every target part's ids.
    const anchors = new Map<string, { systemIds: ReadonlyArray<string>; environmentId?: string }>();
    const idsByDimension = new Map<string, Set<string>>();
    const want = (dimension: string, id: string) => {
      const set = idsByDimension.get(dimension) ?? new Set<string>();
      set.add(id);
      idsByDimension.set(dimension, set);
    };
    for (const member of [...listedNotHolding, ...shortest]) {
      try {
        const anchor = outcome.anchor({ entityId: member.id, state: member.state });
        anchors.set(member.id, anchor);
        for (const systemId of anchor.systemIds) want("systems", systemId);
        if (anchor.environmentId) want("environments", anchor.environmentId);
      } catch {
        // A member without an anchor is listed by id.
      }
    }
    for (const part of resolved.parts) {
      for (const id of part.ids) want(part.dimension, id);
    }
    const names = await describeNames({
      targets: deps.targets,
      reader,
      idsByDimension,
      logger,
    });
    const nameOf = (id: string): string | undefined => {
      const anchor = anchors.get(id);
      if (!anchor) return;
      const systems = anchor.systemIds.flatMap((s) => {
        const name = names.get(`systems:${s}`);
        return name ? [name] : [];
      });
      if (systems.length === 0) return;
      const env = anchor.environmentId
        ? (names.get(`environments:${anchor.environmentId}`) ?? unknownName({ thing: "environment" }))
        : undefined;
      return env ? `${systems.join(", ")} (${env})` : systems.join(", ");
    };
    const summarize = (
      member: { id: string; state: OutcomeEntityState; held?: number },
    ): OutcomeMemberSummary => ({
      id: member.id,
      ...(nameOf(member.id) ? { name: nameOf(member.id) } : {}),
      state: shortState(member.state),
      ...(member.held === undefined ? {} : { heldSeconds: member.held }),
    });

    const membership = resolved.parts.map((part) => {
      const partNames = new Map<string, string>();
      for (const id of part.ids) {
        const name = names.get(`${part.dimension}:${id}`);
        if (name) partNames.set(id, name);
      }
      return summarizeTargetPart({ part, names: partNames, providers: deps.targets });
    });

    return {
      outcomeId: body.id,
      label,
      evaluatedAt: now.toISOString(),
      total: holding.length + notHolding.length,
      holdingCount: holding.length,
      ...(heldSeconds ? { heldSeconds, sinceUnknownCount } : {}),
      notHolding: listedNotHolding.map((m) => summarize(m)),
      notHoldingCount: notHolding.length,
      ...(needSince ? { shortestHolding: shortest.map((m) => summarize(m)) } : {}),
      systemCount: resolved.systemIds.length,
      hiddenSystemCount: resolved.hiddenSystemIds.length,
      instanceCount: uniqueInstances.length,
      missingCount: uniqueInstances.length - states.size,
      membership: isSubjectTarget(body.target)
        ? [`This run's ${subject.systems.length === 1 ? "system" : "systems"}: ${membership.join(" ")}`]
        : membership,
      issues: resolved.issues.map((issue) => issue.message),
      ...(isSubjectTarget(body.target)
        ? { subjectSystemIds: [...subject.systems] }
        : {}),
    };
  } catch (error) {
    return fail(`Could not read "${label}": ${extractErrorMessage(error)}`);
  }
}

/**
 * Resolve every distinct outcome condition (by key) of `conditions` into
 * `{ [key]: snapshot }`. Conditions sharing a key are read once; the state's
 * start is read when any of them has `for`.
 */
export async function resolveOutcomeSnapshots({
  conditions,
  deps,
  reader,
  entityResolverFor,
  logger,
  subject = { systems: [] },
  now = new Date(),
}: {
  conditions: ReadonlyArray<OutcomeConditionBody>;
  deps: OutcomeConditionDeps;
  reader: TargetReader | undefined;
  entityResolverFor: ((kind: string) => EntityKindResolver | undefined) | undefined;
  logger: Logger;
  /** The run's subject, for `{ subject: true }` targets. */
  subject?: RunSubject;
  now?: Date;
}): Promise<Record<string, OutcomeConditionSnapshot>> {
  const byKey = new Map<string, { body: OutcomeConditionBody; needSince: boolean }>();
  for (const body of conditions) {
    const key = outcomeConditionKey(body, { subject });
    const existing = byKey.get(key);
    if (existing) existing.needSince ||= body.for !== undefined;
    else byKey.set(key, { body, needSince: body.for !== undefined });
  }
  const entries = await Promise.all(
    [...byKey.entries()].map(async ([key, { body, needSince }]) => {
      const snapshot = await resolveOutcomeSnapshot({
        body,
        needSince,
        deps,
        reader,
        entityResolverFor,
        logger,
        subject,
        now,
      });
      if (snapshot.error) {
        logger.debug(`outcome condition ${body.id}: ${snapshot.error}`);
      }
      return [key, snapshot] as const;
    }),
  );
  return Object.fromEntries(entries);
}
