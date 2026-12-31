/**
 * Internal types for the automation dispatch engine.
 *
 * These are kept private to `automation-backend` — public API lives in
 * `@checkstack/automation-common` and the package's index re-exports.
 */
import type { QueuedRunEvent } from "../schema";
import type { ServiceRef, RpcClient } from "@checkstack/backend-api";
import type { ReadScope, Logger } from "@checkstack/common";
import type {
  AutomationDefinition,
  Condition,
  RunSubject,
} from "@checkstack/automation-common";
import type { QueueManager } from "@checkstack/queue-api";
import type { FilterRegistry } from "@checkstack/template-engine";
import type { AutomationHealthStateProvider } from "@checkstack/automation-backend-api/host";

import type { ActionRegistry } from "../action-registry";
import type { ArtifactTypeRegistry } from "../artifact-type-registry";
import type { TriggerRegistry } from "../trigger-registry";
import type { ArtifactStore } from "../artifact-store";

import type { RunStateStore } from "./run-state-store";
import type { RunSecretRegistry } from "./run-secret-registry";
import type { EntityKindResolver } from "./state-scope";
import type { OutcomeConditionDeps } from "../outcomes/outcome-conditions";
import type { LatchStore } from "./latch-store";
import type {
  RegisteredOutcome,
  RunAsAccess,
  TargetReader,
} from "@checkstack/automation-backend-api";
import type { EntityRegistry } from "../entity/registry";
import type { TargetProviderLookup } from "../outcomes/target-resolver";

/**
 * What the outcome-trigger gate needs at dispatch time (see
 * `dispatch/outcome-gate.ts`). Optional on {@link DispatchDeps}: without it an
 * outcome trigger never fires (fail closed).
 */
export interface OutcomeDispatchDeps {
  /** Registered outcomes, by qualified id (the trigger's `event`). */
  outcomes: { getOutcome(qualifiedId: string): RegisteredOutcome | undefined };
  /** Target-dimension providers. */
  targets: TargetProviderLookup;
  /**
   * A reader bound to the automation's `runAs` application: members it
   * cannot read are excluded at run time (RLAC).
   */
  readerForApplication: (applicationId: string) => Promise<TargetReader>;
  /** Durable latches for `first` / `all`. */
  latchStore: LatchStore;
  /**
   * Serialize an aggregate evaluation + latch settle per (automation,
   * trigger) with `pg_advisory_xact_lock`. Optional for tests (unserialized).
   */
  withLatchLock?: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
}

/**
 * Persistent dependency bundle threaded through the dispatch engine.
 * Provided once by the plugin entry; reused for every run / step.
 */
export interface DispatchDeps {
  logger: Logger;
  filters: FilterRegistry;
  registries: {
    triggers: TriggerRegistry;
    actions: ActionRegistry;
    artifactTypes: ArtifactTypeRegistry;
  };
  artifactStore: ArtifactStore;
  /** Resolve a platform service ref — passed through to action `execute`. */
  getService: <T>(ref: ServiceRef<T>) => Promise<T>;
  /**
   * Build an RPC client that authenticates as the given APPLICATION (service
   * account). The dispatch engine calls this once per run with the
   * automation's `runAs` and threads the result into every action's
   * `execute` as `context.rpcClient`, so all action data access runs as the
   * bounded service-account principal - never the trusted service client.
   * Optional so unit harnesses that don't exercise action RPC can omit it.
   */
  rpcClientForApplication?: (applicationId: string) => Promise<RpcClient>;
  /**
   * The run's `runAs` service account and what it may access: its effective
   * rules and team roles, as the RPC layer would decide them. It bounds which
   * events reach a run, which live state its conditions read, and what an
   * action that does not go through `rpcClient` may do. Undefined when the
   * account was deleted; a failed lookup throws.
   */
  resolveRunAsAccess: (
    applicationId: string,
  ) => Promise<RunAsAccess | undefined>;
  /**
   * The automations whose artifacts the run's `runAs` application may read
   * (`find_artifact` with `from: any_automation` or another automation's id):
   * the same `automation.automation.read` rule as the UI, global or through
   * team grants (see `resolveArtifactReadScope`). Optional so unit harnesses
   * can omit it; when omitted, cross-automation reads fail closed (nothing).
   */
  artifactReadScopeFor?: (applicationId: string) => Promise<ReadScope>;
  /** Persistence backend for runs / steps / wait locks. */
  runStore: RunStore;
  /** Per-run scope snapshot, ownership and heartbeat. */
  runStateStore: RunStateStore;
  /**
   * Queue manager for crash-safe time-based suspension (`delay` action)
   * and any future queue-backed continuations.
   */
  queueManager: QueueManager;
  /**
   * Health-check client for the sensing layer's scope pre-resolution
   * (`enrichScopeWithState`) and the `for:` dwell re-confirm. Optional so
   * test harnesses and minimal installs that don't sense live state can
   * omit it — enrichment then fails open to an empty `health` namespace,
   * and a dwell with no client re-confirms without a status gate.
   */
  healthStateProvider?: AutomationHealthStateProvider;
  /**
   * Kind-agnostic entity resolver for reactive `wait_until` wake re-eval
   * (reactive automation engine §3.6, §8). On wake, the engine re-enriches
   * scope with EVERY `state.<kind>.<id>` ref the wait depends on, resolved
   * through the framework entity store. Returns a batched `getMany`-style
   * resolver for a registered kind, or `undefined` for an unknown kind (the
   * enrichment then leaves that kind unresolved, fail-open). Optional so test
   * harnesses / minimal installs without the entity store omit it — non-health
   * waits then can't re-resolve their state (health waits still work via
   * `healthStateProvider`).
   */
  entityResolverFor?: (kind: string) => EntityKindResolver | undefined;
  /**
   * What reading an entity needs of the run's service account (see
   * `EntityRegistry.readRequirements`). Without it, conditions on
   * `state.<kind>.<id>` stay unresolved.
   */
  entityReadRequirements?: EntityRegistry["readRequirements"];
  /**
   * Outcome and target-provider registries for outcome CONDITIONS
   * (`enrichScopeWithOutcomes`). Read with the automation's run-as reader
   * (`rpcClientForApplication`) and each kind's durable `read`
   * (`entityResolverFor`). Optional so harnesses without outcomes omit it;
   * an outcome condition then fails closed.
   */
  outcomeConditions?: OutcomeConditionDeps;
  /** Persistence backend for pre-run `for:` dwell timers. */
  dwellStore: DwellStore;
  /** Persistence backend for windowed-count / rate trigger gates. */
  windowStore: WindowStore;
  /**
   * Run-scoped secret registry. When set, the engine wraps each run's
   * `getService` so resolving the secret resolver / connection store
   * registers the resolved values, and the run store masks step / run
   * output before persistence. Optional so tests / minimal installs skip
   * masking. `secretResolverRef` / `connectionStoreRef` carry the
   * service-ref ids to intercept (passed as strings to avoid a dependency
   * cycle from the dispatch core onto the secrets / integration packages).
   */
  secretRegistry?: RunSecretRegistry;
  secretResolverRef?: ServiceRef<unknown>;
  connectionStoreRef?: ServiceRef<unknown>;
  /**
   * Serialize a short critical section under a transaction-scoped advisory
   * lock keyed on `key` (blocks until granted, auto-releases at COMMIT).
   * Used to make the concurrency-mode check-then-create atomic per
   * `(automationId, scopeKey)` so two concurrent fires / a dwell-fire /
   * cross-pod can't both pass a `single`-mode "no active run" check and
   * both create a run. Optional so tests / minimal installs degrade to the
   * unserialized check (correct under a single in-process caller).
   */
  withConcurrencyLock?: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
  /**
   * Ask that the waiting runs of an automation are looked at (a run ended, or
   * one was added). Cheap when nothing waits. Optional for harnesses; the
   * sweeper is the backstop.
   */
  requestQueueDrain?: (args: { automationId: string }) => Promise<void>;
  /**
   * Outcome-trigger runtime (target membership, edge, behavior, latches).
   * Optional so harnesses without outcomes omit it; outcome triggers then
   * never fire.
   */
  outcomes?: OutcomeDispatchDeps;
}

/**
 * A node-style action path. Strings index into "actions", "sequence",
 * etc.; numbers index array positions.
 *
 *   ["actions", 0]                                 // first top-level action
 *   ["actions", 1, "choose", 0, "sequence", 2]     // 3rd action in first choose branch of 2nd action
 *   ["actions", 3, "parallel", 1]                  // 2nd parallel branch of 4th action
 *   ["actions", 4, "repeat", "sequence", 0]        // 1st action in repeat sequence of 5th action
 */
export type ActionPath = ReadonlyArray<string | number>;

/**
 * Serialize an action path for persistence / display. We keep it
 * URL-ish for readability in the run-detail UI.
 *
 *   ["actions", 0]  →  "actions[0]"
 *   ["actions", 1, "choose", 0, "sequence", 2]  →  "actions[1].choose[0].sequence[2]"
 */
export function formatActionPath(path: ActionPath): string {
  let out = "";
  for (const segment of path) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
    } else {
      out += out.length === 0 ? segment : `.${segment}`;
    }
  }
  return out;
}

/**
 * The terminal outcomes of executing a single action.
 */
export type StepOutcome =
  | { kind: "ok" }
  | { kind: "skipped"; reason: string }
  | { kind: "failed"; error: string }
  | { kind: "stopped"; reason?: string; error?: boolean }
  | { kind: "suspended"; stepId: string };

/**
 * The outcomes of walking a sequence (top-level `actions:`, a `choose`
 * branch, a `parallel` branch, a `repeat` iteration body, etc.).
 */
export type SequenceOutcome =
  | { kind: "completed" }
  | { kind: "stopped"; reason?: string; error?: boolean }
  | { kind: "suspended"; suspendingStepId: string };

/**
 * Loaded automation row + parsed definition. Convenience wrapper to keep
 * call sites tidy.
 */
export interface LoadedAutomation {
  id: string;
  name: string;
  status: "enabled" | "disabled";
  definition: AutomationDefinition;
  /**
   * The application (service account) this automation runs as. `null` for
   * legacy rows with no service account assigned - dispatch refuses to run
   * such an automation rather than falling back to the trusted client.
   */
  runAs: string | null;
}

/**
 * Top-level run identity carried through the walker.
 */
export interface RunIdentity {
  runId: string;
  automation: LoadedAutomation;
  /** Operator-assigned trigger id or auto-derived (`event` slug). */
  triggerId: string;
  /** Fully qualified event id that fired. */
  triggerEventId: string;
  contextKey: string | null;
  startedAt: Date;
}

/**
 * Execution context handed to each primitive handler.
 *
 * - `scope` is the template-engine variable bag for the current position
 *   in the tree. The walker rebuilds this when entering / exiting
 *   nested blocks (variables, repeat iterations, etc.).
 * - `payload` is the original trigger payload — convenient for actions
 *   that want to reach it directly.
 * - `consumedArtifacts` is a lazy view — the dispatcher resolves it
 *   when an action declares `consumes` rather than scanning every step.
 */
export interface DispatchContext {
  deps: DispatchDeps;
  run: RunIdentity;
  /** This execution of the run; shared by every nested context. */
  execution: RunExecution;
  payload: Record<string, unknown>;
  /** Mutable variable scope. Modified by `variables` / `repeat`. */
  scope: Record<string, unknown>;
  /** When inside `wait_for_trigger`'s resume path, set to true. */
  resuming: boolean;
  /**
   * Lazily-resolved RPC client bound to the automation's `runAs` service
   * account, cached for the lifetime of this context. Built on first action
   * execution from `deps.rpcClientForApplication`. Do not set directly - use
   * the engine's `resolveRunRpcClient` helper.
   */
  runRpcClient?: RpcClient;
  /** What the `runAs` service account may access; undefined without one. */
  runAsAccess: RunAsAccess | undefined;
}

/**
 * One execution (walk) of a run. Nested contexts share the object, so what one
 * parallel branch records here is seen by the others.
 */
export interface RunExecution {
  /** Token this execution owns the run with (`automation_run_state.owner`). */
  owner: string;
  /** Set once the run was canceled or taken over: nothing further may start. */
  halted: boolean;
  /** Scope outside every `repeat` iteration. */
  rootScope: Record<string, unknown>;
  /** Scope of each `repeat` iteration in progress, by its sequence path. */
  iterationScopes: Record<string, Record<string, unknown>>;
  /** The step this execution runs again instead of continuing after it. */
  retryPath?: string;
}

// ─── Run-store interface ─────────────────────────────────────────────────

/**
 * Persistence operations the dispatch engine needs. Implemented in
 * `run-state.ts` against the Drizzle schema.
 */
export interface RunStore {
  // Runs
  /**
   * Insert the run and its initial state in one transaction, so a run never
   * exists without what a recovery needs. With `dwellId` the dwell that starts
   * it is deleted in the same transaction; throws {@link DwellGoneError} when
   * the dwell is gone already.
   */
  createRun(input: CreateRunInput): Promise<string>;
  /** Whether a delivery already started a run (`automation_runs.dispatch_key`). */
  hasRunFor(args: {
    automationId: string;
    dispatchKey: string;
  }): Promise<boolean>;
  /**
   * Move an ACTIVE run (pending, running, waiting) to `status`. False when the
   * run has ended already: a terminal status is never overwritten.
   */
  updateRunStatus(
    runId: string,
    status: "running" | "waiting" | "success" | "failed" | "cancelled" | "skipped",
    errorMessage?: string,
  ): Promise<boolean>;
  loadRun(runId: string): Promise<LoadedRun | undefined>;
  /**
   * Replace the run's stored subject (the systems it is about). Used when a
   * step widens the subject from an artifact's entity refs
   * (`setRunSubjectFromArtifact`).
   */
  updateRunSubject(runId: string, subject: RunSubject): Promise<void>;
  /**
   * Active-run count. When `contextKey` is omitted, counts across the
   * whole automation (the default per-automation concurrency scope);
   * when provided (including `null`), counts only runs with that context
   * key (the per-context-key scope).
   */
  countActiveRuns(
    automationId: string,
    contextKey?: string | null,
  ): Promise<number>;
  /** Used by `mode: "single"` to detect a pre-existing run. See `countActiveRuns` for `contextKey`. */
  hasActiveRun(
    automationId: string,
    contextKey?: string | null,
  ): Promise<boolean>;
  /** Used by `mode: "restart"` to abort prior runs. See `countActiveRuns` for `contextKey`. */
  cancelActiveRuns(
    automationId: string,
    reason: string,
    contextKey?: string | null,
  ): Promise<string[]>;

  // Waiting runs (`queued` mode). Like the other reads, an omitted
  // `contextKey` means the whole automation.
  countQueuedRuns(automationId: string, contextKey?: string | null): Promise<number>;
  /**
   * Whether the queue that is full now already has its `skipped` run: one that
   * arrived after the oldest run still waiting.
   */
  hasQueueFullRun(args: {
    automationId: string;
    contextKey?: string | null;
    reason: string;
  }): Promise<boolean>;
  /** Count an event that started no run because the automation was busy. */
  recordSkippedEvent(automationId: string): Promise<void>;
  /** The context keys that have waiting runs. */
  listQueuedContextKeys(automationId: string): Promise<Array<string | null>>;
  /** The waiting run that arrived first. */
  nextQueuedRun(args: {
    automationId: string;
    contextKey?: string | null;
  }): Promise<QueuedRun | undefined>;
  /**
   * Start a waiting run: `pending` becomes `running` together with its initial
   * state. False when it no longer waits (canceled, or started elsewhere).
   */
  claimQueuedRun(args: {
    runId: string;
    startedAt: Date;
    triggerPayload: Record<string, unknown>;
    triggerPayloadVersion: number;
    initialState: { owner: string; scopeSnapshot: Record<string, unknown> };
  }): Promise<boolean>;
  /** Cancel every waiting run of an automation. Returns how many there were. */
  cancelQueuedRuns(args: { automationId: string; reason: string }): Promise<number>;
  findAutomationsWithQueuedRuns(): Promise<string[]>;

  // Steps
  createStep(input: CreateStepInput): Promise<string>;
  updateStep(
    stepId: string,
    patch: {
      status: "running" | "success" | "failed" | "skipped" | "waiting";
      errorMessage?: string;
      resultPayload?: Record<string, unknown>;
      incrementAttempts?: boolean;
    },
  ): Promise<void>;
  /**
   * Find the most recent step row for a given `(runId, actionPath)`.
   * Used by container resumes (parallel / repeat) to look up the
   * step they wrote at suspension so they can read accumulated state
   * (branch outcomes, iteration list) from its `result_payload`.
   */
  findStepByPath(
    runId: string,
    actionPath: string,
  ): Promise<LoadedStep | undefined>;

  // Wait locks (for wait_for_trigger + delay + wait_until durability)
  createWaitLock(input: CreateWaitLockInput): Promise<string>;
  /**
   * Insert a `kind: "until"` wait lock PLUS its wake-index dependency rows
   * (one per ref) atomically (reactive automation engine §8.2). The
   * `(waitLockId, ref)` pair is unique, so duplicate refs collapse via
   * `ON CONFLICT DO NOTHING`. Returns the new wait-lock id.
   */
  createWaitLockWithWakeRefs(input: CreateWaitLockWithRefsInput): Promise<string>;
  loadWaitLock(id: string): Promise<LoadedWaitLock | undefined>;
  findWaitLocksFor(
    eventId: string,
    contextKey: string | null,
  ): Promise<LoadedWaitLock[]>;
  /**
   * Wake-index intersection lookup (reactive automation engine §8.2): every
   * `kind: "until"` wait lock that depends on `ref` (exact match) OR on the
   * kind-level wildcard for `ref`'s kind. Generalizes `findWaitLocksFor`.
   */
  findWaitLocksByWakeRef(ref: string): Promise<LoadedWaitLock[]>;
  /** All wait locks of a given kind — powers the sweeper's `until` re-tick. */
  findWaitLocksByKind(kind: WaitLockKind): Promise<LoadedWaitLock[]>;
  /**
   * All wait locks belonging to a run. Used by stalled-recovery to detect
   * a live wait (refuse to from-top recover a genuinely-suspended run) and
   * to delete leftover locks before a from-top re-walk (so recovery
   * doesn't leak a second lock + duplicate delay job).
   */
  findWaitLocksByRun(runId: string): Promise<LoadedWaitLock[]>;
  deleteWaitLock(id: string): Promise<void>;
  /**
   * Record that a wait is over. The first wake counts; a later one changes
   * nothing. Undefined when the lock is gone.
   */
  markWaitLockWoken(input: {
    id: string;
    wokenAt: Date;
    payload?: Record<string, unknown>;
  }): Promise<LoadedWaitLock | undefined>;
  /** Woken locks of runs that wait: a wake nobody continued. */
  findWokenWaitLocks(): Promise<LoadedWaitLock[]>;
  sweepExpiredWaitLocks(now: Date): Promise<LoadedWaitLock[]>;
}

export interface CreateRunInput {
  automationId: string;
  triggerId: string;
  triggerEventId: string;
  triggerPayload: Record<string, unknown>;
  /** The trigger's payload schema version `triggerPayload` was written at (default 1). */
  triggerPayloadVersion?: number;
  contextKey: string | null;
  /** See `automation_runs.dispatch_key`. */
  dispatchKey?: string;
  /** The dwell this run is for; it ends with the run's creation. */
  dwellId?: string;
  /** The execution that starts the run, and the scope it starts with. */
  initialState?: { owner: string; scopeSnapshot: Record<string, unknown> };
  /** The systems the run is about, resolved at run start (see `resolveRunSubject`). Default: empty. */
  subject?: RunSubject;
  /** Insert the run as waiting (`pending`) behind the active one (`queued` mode). */
  queued?: QueuedRunEvent;
  /** Insert the run as already ended (`skipped`) and say why. */
  skipped?: string;
}

/** A run waiting for the run before it. */
export interface QueuedRun extends LoadedRun {
  triggerPayloadVersion: number;
  queuedEvent: QueuedRunEvent | null;
}

/** The dwell a run was to be started for has been fired or canceled already. */
export class DwellGoneError extends Error {
  constructor({ dwellId }: { dwellId: string }) {
    super("This waiting period no longer exists.", { cause: { dwellId } });
    this.name = "DwellGoneError";
  }
}

export interface LoadedRun {
  id: string;
  automationId: string;
  triggerId: string;
  triggerEventId: string;
  triggerPayload: Record<string, unknown>;
  contextKey: string | null;
  /** Null (or absent) for runs created before subjects existed. */
  subject?: RunSubject | null;
  status: string;
  errorMessage: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface CreateStepInput {
  runId: string;
  actionPath: string;
  actionId: string | null;
  actionKind: string;
  providerActionId: string | null;
}

export interface LoadedStep {
  id: string;
  runId: string;
  actionPath: string;
  actionId: string | null;
  actionKind: string;
  status: string;
  attempts: number;
  errorMessage: string | null;
  resultPayload: Record<string, unknown> | null;
  startedAt: Date;
  finishedAt: Date | null;
}

export type WaitLockKind = "trigger" | "delay" | "until" | "retry";

/**
 * Persisted config for a `kind: "until"` wait lock. The condition can be a
 * structured object, so it rides in the lock's `waitConfig` jsonb rather
 * than `filterTemplate`.
 */
export interface UntilWaitConfig {
  condition: Condition;
  continueOnTimeout: boolean;
}

export interface CreateWaitLockInput {
  runId: string;
  actionPath: string;
  kind: WaitLockKind;
  eventId: string;
  contextKey: string | null;
  filterTemplate: string | null;
  timeoutAt: Date | null;
  /** Only set for `kind: "until"`. */
  waitConfig?: UntilWaitConfig | null;
}

/**
 * A reactive `wait_until` suspend: the wait lock plus the wake-index refs
 * its condition depends on (reactive automation engine §8.2). `kind` is
 * always `"until"`; the refs are the `${kind}:${id}` (or `${kind}:*`)
 * strings the condition reads.
 */
export interface CreateWaitLockWithRefsInput {
  runId: string;
  actionPath: string;
  eventId: string;
  contextKey: string | null;
  timeoutAt: Date | null;
  waitConfig: UntilWaitConfig;
  /** Wake-index dependency refs (`${kind}:${id}` or `${kind}:*`). */
  wakeRefs: ReadonlyArray<string>;
}

export interface LoadedWaitLock {
  id: string;
  runId: string;
  actionPath: string;
  kind: WaitLockKind;
  eventId: string;
  contextKey: string | null;
  filterTemplate: string | null;
  timeoutAt: Date | null;
  waitConfig: UntilWaitConfig | null;
  /** When the wait was over, once it is (see `markWaitLockWoken`). */
  wokenAt: Date | null;
  wakePayload: Record<string, unknown> | null;
  createdAt: Date;
}

// ─── Dwell-timer store interface ─────────────────────────────────────────

/** Candidate dwell to arm. `fireAt` is used only on a fresh INSERT. */
export interface UpsertDwellInput {
  automationId: string;
  triggerId: string;
  eventId: string;
  contextKey: string | null;
  armedStatus: string | null;
  payloadSnapshot: Record<string, unknown>;
  /** The payload schema version `payloadSnapshot` was written at (default 1). */
  payloadVersion?: number;
  actorSnapshot: Record<string, unknown>;
  fireAt: Date;
  /** Replace a dwell that was armed before this time. */
  restartBefore?: Date;
}

export interface LoadedDwell {
  id: string;
  automationId: string;
  triggerId: string;
  eventId: string;
  contextKey: string | null;
  armedStatus: string | null;
  payloadSnapshot: Record<string, unknown>;
  payloadVersion: number;
  actorSnapshot: Record<string, unknown>;
  fireAt: Date;
  createdAt: Date;
}

/** Result of an idempotent {@link DwellStore.arm}. */
export interface ArmDwellResult {
  id: string;
  /**
   * True when a NEW dwell row was inserted; false when a dwell already
   * existed for the key and was preserved unchanged.
   */
  created: boolean;
  /**
   * The row's `fireAt` — for a continuation this is the ORIGINAL arm
   * deadline, NOT the incoming candidate, so a `for:` window measures
   * "continuously matched since first arm" (HA semantics).
   */
  fireAt: Date;
}

/**
 * Persistence for pre-run `for:` dwell timers. The dwell row is the
 * source of truth; the `automation-dwell` queue job is just the wake
 * signal, and cancellation is a row delete (constraint 2).
 */
export interface DwellStore {
  /**
   * Arm a dwell idempotently on the unique
   * `(automationId, triggerId, contextKey)` key.
   *
   *   - No row exists → INSERT with the supplied `fireAt` + snapshot.
   *   - A row already exists → preserve it UNCHANGED (same `fireAt`), unless it
   *     was armed before `restartBefore`: what it waited on ended in between.
   *
   * This is the correct `for:` semantic: a re-fire while the dwell is
   * still armed must NOT push the deadline forward, or a continuously
   * re-firing trigger (e.g. a level-triggered numeric_state) would never
   * elapse.
   */
  arm(input: UpsertDwellInput): Promise<ArmDwellResult>;
  load(id: string): Promise<LoadedDwell | undefined>;
  /** Every dwell armed for a context key, across automations. */
  findByContextKey(contextKey: string): Promise<LoadedDwell[]>;
  /** Look up the single dwell for a key, if armed. */
  findByKey(
    automationId: string,
    triggerId: string,
    contextKey: string | null,
  ): Promise<LoadedDwell | undefined>;
  /**
   * Delete one dwell (canceled, or decided not to fire). Idempotent. Returns
   * `true` only if THIS call deleted the row. A dwell that starts a run is
   * deleted by `RunStore.createRun` instead, together with the insert.
   */
  delete(id: string): Promise<boolean>;
  /** Delete by key (early cancel on the inverse signal). Idempotent. */
  deleteByKey(
    automationId: string,
    triggerId: string,
    contextKey: string | null,
  ): Promise<void>;
  /** Drop every dwell for an automation (disabled / deleted). */
  deleteForAutomation(automationId: string): Promise<void>;
  /** Dwells whose `fireAt` has passed — the sweeper fallback. */
  sweepExpired(now: Date): Promise<LoadedDwell[]>;
}

// ─── Windowed-count store interface ──────────────────────────────────────

/** Re-fire policy for a windowed-count gate. */
export type WindowRefire = "every" | "once";

/** Inputs to {@link WindowStore.recordAndCount}. */
export interface RecordWindowInput {
  automationId: string;
  triggerId: string;
  eventId: string;
  contextKey: string | null;
  /** Recording the same key again counts once (a redelivered event). */
  dispatchKey?: string;
  /** When the qualifying occurrence happened (the recorded row's timestamp). */
  occurredAt: Date;
  /** Trailing sliding window, in minutes. */
  windowMinutes: number;
  /** Occurrences within the window that arm the trigger. */
  threshold: number;
  /** `every` fires at/over the threshold; `once` fires only on the crossing edge. */
  refire: WindowRefire;
}

/**
 * Persistence for windowed-count / rate trigger gates. The append log is the
 * source of truth; the in-window COUNT is a pure DB read, so every pod agrees.
 */
export interface WindowStore {
  /**
   * Append one qualifying occurrence and decide whether the trigger fires:
   *
   *  - records the row at `occurredAt`,
   *  - counts rows for `(automationId, triggerId, contextKey)` whose
   *    `occurredAt >= occurredAt - windowMinutes` (the new row is included),
   *  - returns `true` iff the re-fire policy fires for this occurrence:
   *      `every` → `newCount >= threshold`,
   *      `once`  → `newCount === threshold` (the crossing edge).
   *
   * An occurrence whose `dispatchKey` is recorded already is not added again; the
   * answer is the one it got the first time.
   */
  recordAndCount(input: RecordWindowInput): Promise<boolean>;
  /** Delete occurrences older than `cutoff` — the sweeper's TTL prune. */
  sweepExpired(cutoff: Date): Promise<void>;
  /** Drop every occurrence for an automation (disabled / deleted). */
  deleteForAutomation(automationId: string): Promise<void>;
}
