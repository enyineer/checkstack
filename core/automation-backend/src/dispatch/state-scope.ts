/**
 * Live-state pre-resolution for the sensing layer (Wave 2 Phase 14).
 *
 * The template engine is strictly synchronous and has no call syntax, so
 * a template can never query the database inline. Instead, live health
 * state is resolved up front (one batched query per evaluation) and
 * folded into the scope under a `health` namespace, then read as plain
 * data: `{{ health.system.status }}`, `{{ health.system.in_status_since }}`.
 *
 * This mirrors `resolveConsumedArtifacts` (which awaits the artifact
 * store and folds the result into scope before an action runs) and HA's
 * approach of resolving trigger entities up front rather than lazily.
 *
 * Resolution policy (decision D2): implicitly resolve the system named by
 * the trigger's `contextKey`, plus any ids listed in the automation's
 * `uses_state` escape hatch. The resolved set is bounded; truncation is
 * logged, never silent.
 */
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { subjectFromScope } from "@checkstack/automation-common";
import type { AutomationHealthStateProvider as HealthStateProvider } from "@checkstack/automation-backend-api/host";
import {
  collectOutcomeConditions,
  OUTCOME_SCOPE_ROOT,
  outcomeConditionKey,
  resolveOutcomeSnapshots,
  type OutcomeConditionBody,
  type OutcomeConditionDeps,
  type OutcomeConditionSnapshot,
} from "../outcomes/outcome-conditions";
import {
  runAsProblems,
  type RunAsAccess,
  type TargetReader,
} from "@checkstack/automation-backend-api";
import { readableHealthIds } from "./run-as";
import type { DispatchDeps, LoadedAutomation } from "./types";

/**
 * Hard cap on systems resolved per evaluation. `uses_state` is already
 * schema-capped at 50; this is the runtime backstop including the
 * implicit context system.
 */
export const MAX_RESOLVED_SYSTEMS = 50;

/** snake_case state shape exposed to templates under `health.*`. */
export interface ScopeHealthState {
  status: string;
  in_status_since: string | null;
  in_status_for_ms: number;
  latency_ms?: number;
  avg_latency_ms?: number;
  p95_latency_ms?: number;
  success_rate?: number;
  last_run_at?: string;
  in_maintenance: boolean;
  /** Status changes in the trailing window (generalized flapping). */
  transitions_in_window: number;
  /** The window (minutes) `transitions_in_window` was counted over. */
  transition_window_minutes: number;
  evaluated_at: string;
}

/** The `health` namespace folded into scope. */
export interface ScopeHealthNamespace {
  /** State of the system named by the trigger's contextKey, if resolvable. */
  system?: ScopeHealthState;
  /** State of every resolved system, keyed by system id. */
  systems: Record<string, ScopeHealthState>;
}

/**
 * Map a wire `HealthStateResponse` (Date fields, camelCase) into the
 * snake_case, ISO-string shape templates read. ISO strings (not Date
 * objects) so the duration filters (`older_than`, `duration_since`)
 * receive parseable values and snapshots serialize cleanly.
 */
function toScopeState(state: {
  status: string;
  inStatusSince: Date | string | null;
  inStatusForMs: number;
  latencyMs?: number;
  avgLatencyMs?: number;
  p95LatencyMs?: number;
  successRate?: number;
  lastRunAt?: Date | string;
  inMaintenance: boolean;
  transitionsInWindow: number;
  transitionWindowMinutes: number;
  evaluatedAt: Date | string;
}): ScopeHealthState {
  const iso = (v: Date | string | null | undefined): string | undefined => {
    if (v == null) return undefined;
    return v instanceof Date ? v.toISOString() : v;
  };
  return {
    status: state.status,
    in_status_since: iso(state.inStatusSince) ?? null,
    in_status_for_ms: state.inStatusForMs,
    latency_ms: state.latencyMs,
    avg_latency_ms: state.avgLatencyMs,
    p95_latency_ms: state.p95LatencyMs,
    success_rate: state.successRate,
    last_run_at: iso(state.lastRunAt),
    in_maintenance: state.inMaintenance,
    transitions_in_window: state.transitionsInWindow,
    transition_window_minutes: state.transitionWindowMinutes,
    evaluated_at: iso(state.evaluatedAt) ?? new Date().toISOString(),
  };
}

export interface EnrichScopeArgs {
  /** The mutable scope to fold `health` into. Returned for convenience. */
  scope: Record<string, unknown>;
  client: HealthStateProvider | undefined;
  logger: Logger;
  /** Resolved trigger context key — treated as the implicit system id. */
  contextKey: string | null;
  /** Extra system ids from the automation's `uses_state` escape hatch. */
  usesState?: ReadonlyArray<string>;
  /**
   * Trailing window (minutes) for the folded `transitions_in_window`
   * count (the automation's `state_window_minutes`). Provider default
   * (60) applies when omitted.
   */
  transitionWindowMinutes?: number;
  /** The run's service account; only the systems it may read are resolved. */
  runAsAccess: RunAsAccess | undefined;
}

/**
 * Resolve live health state for the implicit context system + any
 * `uses_state` ids and fold it into `scope.health`. One batched
 * `getBulkHealthState` call. Fail-open: a missing client or a provider
 * error yields an empty `health` namespace and a warn-log — a
 * healthcheck outage never wedges unrelated automations. Only a failed read of
 * the service account's access throws: the caller's event is then retried
 * instead of being judged on state that merely looks unknown.
 *
 * Environment-aware (Phase 3b): a `health` id resolved here may be either the
 * bare `"<systemId>"` (the system ROLLUP) or `"<systemId>::<environmentId>"`
 * (a PER-ENVIRONMENT view). Whatever id is passed flows OPAQUELY through
 * `getBulkHealthState`, which parses the `::` and resolves the right slice
 * server-side, keyed by the same id — so `scope.health.systems["<sys>::<env>"]`
 * gets the per-env snapshot and `scope.health.systems["<sys>"]` gets the
 * rollup, with no parsing here.
 *
 * Which ids reach here:
 *  - `contextKey` is supplied by the firing trigger. For the ENTITY-DRIVEN
 *    health triggers it is the changed entity id — the bare `"<systemId>"` for
 *    a system-rollup change, the env-qualified `"<systemId>::<env>"` for a
 *    per-environment change — so the implicit `scope.health.system` resolves
 *    to the rollup or the per-env view to match the change that fired.
 *  - Any `uses_state` ref is taken verbatim, so an automation can ALSO read a
 *    specific environment explicitly via a `"<systemId>::<env>"` ref regardless
 *    of which id fired.
 *
 * NOTE: the `MAX_RESOLVED_SYSTEMS` cap counts these ids, so a system referenced
 * across many environments consumes more of the cap.
 */
export async function enrichScopeWithState(
  args: EnrichScopeArgs,
): Promise<Record<string, unknown>> {
  const {
    scope,
    client,
    logger,
    contextKey,
    usesState,
    transitionWindowMinutes,
    runAsAccess,
  } = args;

  // Build the bounded, de-duplicated id set: implicit context system first.
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (id.length === 0 || seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };
  if (contextKey) add(contextKey);
  for (const id of usesState ?? []) add(id);

  // Nothing to resolve, or no client wired — still expose an empty
  // namespace so templates referencing `health.systems` don't throw.
  const emptyNamespace: ScopeHealthNamespace = { systems: {} };
  if (ids.length === 0 || !client) {
    scope.health = emptyNamespace;
    return scope;
  }

  let resolveIds = ids;
  if (ids.length > MAX_RESOLVED_SYSTEMS) {
    logger.warn(
      `enrichScopeWithState: resolving only the first ${MAX_RESOLVED_SYSTEMS} of ${ids.length} requested systems (cap reached)`,
    );
    resolveIds = ids.slice(0, MAX_RESOLVED_SYSTEMS);
  }

  const readableIds = await readableHealthIds({ ids: resolveIds, runAsAccess });
  if (readableIds.length === 0) {
    scope.health = emptyNamespace;
    return scope;
  }

  try {
    const { states } = await client.getBulkHealthState({
      systemIds: readableIds,
      transitionWindowMinutes,
    });
    const systems: Record<string, ScopeHealthState> = {};
    for (const [id, state] of Object.entries(states)) {
      systems[id] = toScopeState(state);
    }
    const namespace: ScopeHealthNamespace = {
      systems,
      system: contextKey ? systems[contextKey] : undefined,
    };
    scope.health = namespace;
    return scope;
  } catch (error) {
    logger.warn(
      `enrichScopeWithState: failed to resolve health state; falling back to empty namespace: ${
        extractErrorMessage(error)
      }`,
    );
    scope.health = emptyNamespace;
    return scope;
  }
}

// ─── Generic entity scope enrichment (reactive automation engine §3.6) ──────
//
// Two complementary projections of live state coexist by design, not as a
// migration shim:
//
//   - `scope.health.*` (rich condition snapshot) — populated by
//     `enrichScopeWithState` above. It carries the FULL health aggregate
//     (status, latency_ms, p95_latency_ms, success_rate, in_status_since,
//     in_status_for_ms, in_maintenance, transitions_in_window, …) that the
//     structured `state` / `numeric_state` condition evaluators read. The
//     health aggregate is not stored as a framework entity row, so it is
//     resolved through the healthcheck RPC, not the entity store.
//
//   - `scope.state.<kind>.<id>.<field>` (minimal reactive entity view) —
//     populated here. It carries the small reactive subset each kind's
//     `defineEntity` exposes through its plugin `read` accessor (e.g. an
//     incident's `{ status, severity }`, or health's
//     `{ status, healthyChecks, totalChecks }`). This is what the reactive
//     `wait_until` wake re-eval resolves so a wait on any entity kind sees
//     current state after a change.
//
// The two are kept strictly separate: this generic path folds ONLY
// `scope.state.<kind>.<id>` and never writes `scope.health`. The wait
// re-eval (`reEnrichWaitScope`) resolves health via the RICH RPC path and
// EXCLUDES the `health` kind from the refs it passes here, so health is
// resolved at most once per scope build and conditions always read the rich
// `scope.health` snapshot.

/** A `{kind, id}` entity reference to pre-resolve into scope. */
export interface EntityRef {
  kind: string;
  id: string;
}

/**
 * Batched, per-kind resolver — `getMany(ids)` for a single kind, mirroring
 * `getBulkHealthState`. Missing ids are simply absent from the result.
 */
export type EntityKindResolver = (
  ids: ReadonlyArray<string>,
) => Promise<Record<string, Record<string, unknown>>>;

export interface EnrichScopeWithEntitiesArgs {
  /** The mutable scope to fold `state.<kind>.<id>` into. Returned for convenience. */
  scope: Record<string, unknown>;
  logger: Logger;
  /** The refs to resolve (deduped + bounded internally). */
  refs: ReadonlyArray<EntityRef>;
  /** Resolve a `getMany` resolver for a kind, or undefined if unknown. */
  resolverFor: (kind: string) => EntityKindResolver | undefined;
  /** What reading an entity needs, by its kind's declaration. */
  readRequirements: DispatchDeps["entityReadRequirements"];
  /** The run's service account; an entity it may not read stays unresolved. */
  runAsAccess: RunAsAccess | undefined;
}

/** Read the `state` namespace off scope, creating it if absent. */
function stateNamespace(
  scope: Record<string, unknown>,
): Record<string, Record<string, Record<string, unknown>>> {
  const existing = scope.state;
  if (
    typeof existing === "object" &&
    existing !== null &&
    !Array.isArray(existing)
  ) {
    return existing as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
  }
  const fresh: Record<string, Record<string, Record<string, unknown>>> = {};
  scope.state = fresh;
  return fresh;
}

/**
 * Resolve the given entity refs through their per-kind resolvers and fold
 * them into `scope.state.<kind>.<id>`. Refs are de-duplicated per kind and
 * the total resolved set is bounded by {@link MAX_RESOLVED_SYSTEMS} (the
 * runtime backstop). A kind with no resolver, or a resolver error, is
 * fail-open: the kind is left absent and a warn is logged — one kind's
 * outage never wedges unrelated automations. A failed read of the service
 * account's access throws, as in {@link enrichScopeWithState}.
 *
 * This folds ONLY `scope.state.<kind>.<id>`. The rich `scope.health.*`
 * condition snapshot is owned exclusively by `enrichScopeWithState` (the
 * health aggregate is computed on read via the healthcheck RPC, not stored
 * as a framework entity row), so this generic path never touches it.
 */
export async function enrichScopeWithEntities(
  args: EnrichScopeWithEntitiesArgs,
): Promise<Record<string, unknown>> {
  const { scope, logger, refs, resolverFor, readRequirements, runAsAccess } =
    args;
  const state = stateNamespace(scope);

  // Group de-duplicated ids per kind, bounded overall.
  const byKind = new Map<string, string[]>();
  const seen = new Set<string>();
  let total = 0;
  let capped = false;
  for (const { kind, id } of refs) {
    if (kind.length === 0 || id.length === 0) continue;
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    if (total >= MAX_RESOLVED_SYSTEMS) {
      capped = true;
      break;
    }
    seen.add(key);
    total += 1;
    const ids = byKind.get(kind);
    if (ids) ids.push(id);
    else byKind.set(kind, [id]);
  }
  if (capped) {
    logger.warn(
      `enrichScopeWithEntities: resolving only the first ${MAX_RESOLVED_SYSTEMS} refs (cap reached)`,
    );
  }

  for (const [kind, ids] of byKind) {
    const resolver = resolverFor(kind);
    if (!resolver) {
      logger.warn(
        `enrichScopeWithEntities: no resolver for kind "${kind}"; leaving it unresolved`,
      );
      continue;
    }
    let resolved: Awaited<ReturnType<EntityKindResolver>>;
    try {
      resolved = await resolver(ids);
    } catch (error) {
      logger.warn(
        `enrichScopeWithEntities: failed to resolve kind "${kind}": ${
          extractErrorMessage(error)
        }`,
      );
      continue;
    }
    const kindBucket = state[kind] ?? {};
    for (const [id, entityState] of Object.entries(resolved)) {
      const requires = readRequirements?.({
        kind,
        id,
        state: entityState,
        deleted: false,
      });
      if (!requires) {
        logger.warn(
          `enrichScopeWithEntities: kind "${kind}" does not declare who may read it (readRequires); leaving it unresolved`,
        );
        break;
      }
      const problems = await runAsProblems({ runAsAccess, requires });
      if (problems.length > 0) {
        logger.debug(
          `enrichScopeWithEntities: leaving ${kind} ${id} unresolved: ${problems.join(" ")}`,
        );
        // A value read earlier in the run must not outlive the access.
        delete kindBucket[id];
        continue;
      }
      kindBucket[id] = entityState;
    }
    state[kind] = kindBucket;
  }

  return scope;
}

// ─── Outcome condition enrichment ─────────────────────────────────────────
//
// An outcome condition ("System is in maintenance" for a target, any / all,
// optionally for a duration) needs the target resolved, the outcome's
// instances enumerated and their durable state read: all async. It is
// resolved here, wherever the other enrichers run, and folded into
// `scope.outcomes[<key>]` (see outcomes/outcome-conditions.ts); the sync
// evaluator only reads that snapshot. Every read goes through the target
// providers and the kind's durable `read`, so it answers the same on every
// pod; nothing is cached between evaluations.

export interface EnrichScopeWithOutcomesArgs {
  /** The mutable scope to fold `outcomes.<key>` into. Returned for convenience. */
  scope: Record<string, unknown>;
  logger: Logger;
  /** The outcome conditions to resolve (deduplicated by key). */
  conditions: ReadonlyArray<OutcomeConditionBody>;
  /** Registries; absent = outcome conditions are not available here. */
  outcomeDeps: OutcomeConditionDeps | undefined;
  /** The run-as principal's reader; resolved only when there is work. */
  reader: () => Promise<TargetReader | undefined>;
  entityResolverFor: ((kind: string) => EntityKindResolver | undefined) | undefined;
  now?: Date;
}

/** Read the `outcomes` namespace off scope, creating it if absent. */
function outcomesNamespace(
  scope: Record<string, unknown>,
): Record<string, OutcomeConditionSnapshot> {
  const existing = scope[OUTCOME_SCOPE_ROOT];
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    return existing as Record<string, OutcomeConditionSnapshot>;
  }
  const fresh: Record<string, OutcomeConditionSnapshot> = {};
  scope[OUTCOME_SCOPE_ROOT] = fresh;
  return fresh;
}

/**
 * Resolve the given outcome conditions and fold their snapshots into
 * `scope.outcomes`. A no-op without conditions. Never throws: a condition
 * that cannot be resolved gets a snapshot with `error`, which makes the
 * evaluator throw (fail closed) and the explainer say why.
 */
export async function enrichScopeWithOutcomes(
  args: EnrichScopeWithOutcomesArgs,
): Promise<Record<string, unknown>> {
  const { scope, logger, conditions, outcomeDeps, entityResolverFor } = args;
  if (conditions.length === 0) return scope;
  const now = args.now ?? new Date();
  const namespace = outcomesNamespace(scope);
  // `{ subject: true }` targets resolve to the run's subject, read from the
  // scope (seeded at run start, updated by `set_subject`), so every caller
  // (run start, resume, gate, wait_until, explain) gets it without threading.
  const subject = subjectFromScope(scope);

  if (!outcomeDeps) {
    for (const body of conditions) {
      namespace[outcomeConditionKey(body, { subject })] = {
        outcomeId: body.id,
        label: body.id,
        evaluatedAt: now.toISOString(),
        error: "Outcome conditions are not available here.",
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
    return scope;
  }

  let reader: TargetReader | undefined;
  try {
    reader = await args.reader();
  } catch (error) {
    logger.warn(
      `enrichScopeWithOutcomes: could not build the run-as reader; outcome conditions fail closed: ${extractErrorMessage(error)}`,
    );
  }
  const snapshots = await resolveOutcomeSnapshots({
    conditions,
    deps: outcomeDeps,
    reader,
    entityResolverFor,
    logger,
    subject,
    now,
  });
  Object.assign(namespace, snapshots);
  return scope;
}

/**
 * The run-as reader of an automation: its `runAs` service account through
 * `rpcClientForApplication`. Undefined without a service account (outcome
 * conditions then fail closed, like actions refuse to run).
 */
export function runAsTargetReader({
  runAs,
  rpcClientForApplication,
}: {
  runAs: string | null;
  rpcClientForApplication: ((applicationId: string) => Promise<RpcClient>) | undefined;
}): () => Promise<TargetReader | undefined> {
  return async () => {
    if (!runAs || !rpcClientForApplication) return;
    return { rpcClient: await rpcClientForApplication(runAs) };
  };
}

/**
 * Dispatch-side convenience: resolve the outcome conditions of an automation
 * (every one in its definition, or the given ones) with its run-as reader.
 */
export async function enrichRunScopeWithOutcomes({
  scope,
  deps,
  automation,
  conditions,
  now,
}: {
  scope: Record<string, unknown>;
  deps: Pick<
    DispatchDeps,
    "logger" | "outcomeConditions" | "rpcClientForApplication" | "entityResolverFor"
  >;
  automation: Pick<LoadedAutomation, "definition" | "runAs">;
  /** Default: every outcome condition reachable in the definition. */
  conditions?: ReadonlyArray<OutcomeConditionBody>;
  now?: Date;
}): Promise<Record<string, unknown>> {
  return enrichScopeWithOutcomes({
    scope,
    logger: deps.logger,
    conditions:
      conditions ??
      collectOutcomeConditions(automation.definition).map((found) => found.body),
    outcomeDeps: deps.outcomeConditions,
    reader: runAsTargetReader({
      runAs: automation.runAs,
      rpcClientForApplication: deps.rpcClientForApplication,
    }),
    entityResolverFor: deps.entityResolverFor,
    now,
  });
}
