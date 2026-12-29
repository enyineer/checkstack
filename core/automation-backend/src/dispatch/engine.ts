/**
 * Automation dispatch engine.
 *
 * Walks an automation's action tree, executing each of the 10 primitive
 * kinds (`action`, `choose`, `parallel`, `delay`, `repeat`, `variables`,
 * `condition`, `stop`, `wait_for_trigger`, `sequence`). Persists run +
 * step state via the `RunStore`, scope snapshots via the
 * `RunStateStore`, and queue-backed suspensions via the `QueueManager`.
 *
 * Durability properties guaranteed by this engine:
 *
 *   1. **Restart safety.** After every successful step the engine
 *      writes a scope snapshot keyed on `runId`. If the host process
 *      dies, the stalled-run sweeper (`stalled-sweeper.ts`) picks up
 *      any run whose heartbeat is older than the threshold, acquires
 *      a Postgres advisory lock, and resumes from the snapshot.
 *
 *   2. **Horizontal scaling.** All trigger subscriptions use
 *      `mode: "work-queue"` so exactly one instance processes a given
 *      trigger event. Resume paths additionally take a Postgres
 *      session-level advisory lock per runId, so even two sweepers
 *      racing for the same stalled run can't both execute it.
 *
 *   3. **Suspensions anywhere.** `wait_for_trigger` and `delay` are
 *      supported at the top level, inside any depth of `choose`, inside
 *      `parallel` branches (each branch's state is tracked on the
 *      parallel step's `result_payload.branchOutcomes` so a resume
 *      doesn't re-execute siblings), and inside `repeat` iterations
 *      (the loop continues from the iteration after the resumed one;
 *      for_each lists are cached on the step so the iteration order is
 *      stable across the suspension). The `sequence` primitive wraps
 *      multi-action branches so a parallel branch can hold a full
 *      open/wait/close lifecycle.
 *
 *   4. **Queue-backed delay.** Every `delay` action persists a wait
 *      lock of `kind: "delay"` AND enqueues a scheduled job on the
 *      `automation-delay` queue. The queue is the wake-up trigger;
 *      the lock is the durable state. If the queue job is lost (Redis
 *      flush, etc.) the stalled sweeper still catches the expired
 *      lock at its `timeoutAt`.
 *
 *   5. **Stalled-recovery safety boundary.** The sweeper refuses to
 *      recover a run whose last-completed action is inside a `parallel`
 *      branch when no wait lock exists — branch concurrency state was
 *      lost, so neither re-running nor skip-and-continue is safe.
 *      Intentional waits inside parallel branches use the wait-lock
 *      resume path and are unaffected.
 */
import { expireRun, isTooLate } from "./staleness";
import type {
  Action,
  ChooseInput,
  Condition,
  ConditionGuardInput,
  DelayInput,
  ParallelInput,
  ProviderAction,
  RepeatInput,
  SequenceInput,
  CloseArtifactInput,
  CloseArtifactStepResult,
  FindArtifactInput,
  FindArtifactStepResult,
  SetSubjectInput,
  StopInput,
  VariablesInput,
  WaitForTriggerInput,
  WaitUntilInput,
} from "@checkstack/automation-common";
import { CONDITION_GATE_MESSAGE, EMPTY_RUN_SUBJECT } from "@checkstack/automation-common";
import {
  applyRunSubject,
  artifactTypeOfActionId,
  resolveRunSubject,
  resolveSetSubject,
  setSubjectLookups,
} from "./run-subject";
import { NoSubjectStopError } from "../outcomes/outcome-condition-inspect";
import {
  SYSTEM_ACTOR,
  extractErrorMessage,
  type Actor,
} from "@checkstack/common";
import type {
  TemplateContext,
} from "@checkstack/template-engine";

import { actionErrorMessage, lifecycleEntityOf, type ActionRunScope, type ArtifactLifecycle, type RegisteredAction, type RegisteredTrigger, type RunAsAccess } from "@checkstack/automation-backend-api";
import type { PersistedArtifact } from "../artifact-store";
import {
  artifactRowOf,
  bindArtifact,
  resolveArtifactKey,
  resolveFindArtifactKeys,
  resolveFindArtifactSource,
  unbindArtifact,
} from "./find-artifact";
import { detectActionKind, type ActionKind } from "./action-kind";
import { checkProducedArtifact } from "./artifact-validation";
import { wrapGetServiceForRun } from "./run-secret-registry";
import { reseedRunSecretRegistry } from "./reseed-run-secrets";
import { coreServices } from "@checkstack/backend-api";
import {
  collectDefinitionSecretValues,
  inflateActionConfigSecrets,
} from "../action-config-secrets";
import { evaluateCondition } from "./condition";
import { CONDITION_READ_KEY, traceFailedCondition } from "./condition-reads";
import { parseActionPath } from "./path-nav";
import {
  renderConfig,
  renderExpression,
  renderString,
  renderValue,
} from "./render";
import {
  buildInitialScope,
  extendVariables,
  localArtifactName,
  migrateStoredArtifactData,
  resolveConsumedArtifacts,
  withRepeatContext,
  seedContextArtifacts,
} from "./scope";
import {
  enrichRunScopeWithOutcomes,
  enrichScopeWithEntities,
  enrichScopeWithState,
  type EntityRef,
} from "./state-scope";
import {
  extractWakeRefs,
  refToString,
  HEALTH_ENTITY_KIND,
} from "./wake-refs";
import {
  eventReadProblems,
  resolveRunAsAccount,
  RUN_AS_DELETED_ERROR,
  RUN_AS_UNSET_ERROR,
  type RunAsAccount,
} from "./run-as";
import { outcomeConditionsIn } from "../outcomes/outcome-conditions";
import {
  formatActionPath,
  type ActionPath,
  type DispatchContext,
  type DispatchDeps,
  type LoadedAutomation,
  type SequenceOutcome,
  type StepOutcome,
} from "./types";

/**
 * Per-run deps whose `getService` registers every resolved secret value
 * into the run-scoped secret registry (for run-wide output masking). When
 * the registry / ref-ids aren't configured (tests / minimal installs),
 * the deps pass through unchanged.
 */
function withRunSecretCapture(
  deps: DispatchDeps,
  runId: string,
): DispatchDeps {
  if (
    !deps.secretRegistry ||
    !deps.secretResolverRef ||
    !deps.connectionStoreRef
  ) {
    return deps;
  }
  return {
    ...deps,
    getService: wrapGetServiceForRun({
      getService: deps.getService,
      runId,
      registry: deps.secretRegistry,
      resolverRef: deps.secretResolverRef,
      connectionStoreRef: deps.connectionStoreRef,
    }),
  };
}

/**
 * Resolve (and cache on the context) the RPC client bound to this run's
 * `runAs` SERVICE ACCOUNT. Every action calls plugin procedures through this
 * client, so all automation data access authenticates as the bounded
 * service-account principal - never the trusted service client. Throws
 * (failing the action/run) when no service account is assigned, rather than
 * silently falling back to god mode.
 */
async function resolveRunRpcClient(
  ctx: DispatchContext,
): ReturnType<NonNullable<DispatchDeps["rpcClientForApplication"]>> {
  if (ctx.runRpcClient) return ctx.runRpcClient;
  const runAs = ctx.run.automation.runAs;
  if (!runAs) {
    throw new Error(
      `Automation "${ctx.run.automation.name}" (${ctx.run.automation.id}) has no service account (runAs) assigned; assign one before it can run.`,
    );
  }
  const factory = ctx.deps.rpcClientForApplication;
  if (!factory) {
    throw new Error(
      "Dispatch is misconfigured: no rpcClientForApplication factory is available to build the run's service-account client.",
    );
  }
  ctx.runRpcClient = await factory(runAs);
  return ctx.runRpcClient;
}

/**
 * Verify the run's `runAs` service account holds every access rule the action
 * declares in `requiredAccessRules`. Returns an error string to fail the step,
 * or `undefined` when the action is allowed. Fails CLOSED: an action that
 * declares rules cannot run without a `runAs`.
 */
function checkActionAccess(
  registered: RegisteredAction,
  ctx: DispatchContext,
): string | undefined {
  const required = registered.requiredAccessRules ?? [];
  if (required.length === 0) return undefined;

  const access = ctx.runAsAccess;
  if (!access) {
    return `Action "${registered.qualifiedId}" requires access rules (${required.join(", ")}) but the automation has no service account (runAs) assigned.`;
  }

  const missing = required.filter((rule) => !access.holdsRule({ rule }));
  if (missing.length === 0) return undefined;

  return `Service account "${access.principal.name}" is not permitted to run "${registered.qualifiedId}": missing access rule(s) ${missing.join(", ")}. Grant the rule(s) to the service account's role.`;
}

/**
 * Re-seed a resuming pod's run mask set from the automation's declared
 * secret refs. The run's masking registry is in-memory and per-process, so
 * a pod that did NOT originally resolve the run's secrets (the resume /
 * stalled-recovery case) starts with an EMPTY mask set — letting a carried
 * scope value / artifact / error persist unmasked. Re-resolving the
 * declared `secretEnv` mappings + connection refs through the run's wrapped
 * `getService` (which auto-registers) re-populates the same least-privilege
 * set before we walk + persist. No-op when masking isn't wired (tests /
 * minimal installs) or when `ctx.deps.getService` wasn't wrapped.
 */
async function reseedRunMaskSet(
  deps: DispatchDeps,
  wrappedDeps: DispatchDeps,
  runId: string,
  automation: LoadedAutomation,
): Promise<void> {
  if (
    !deps.secretRegistry ||
    !deps.secretResolverRef ||
    !deps.connectionStoreRef
  ) {
    return;
  }
  await reseedRunSecretRegistry({
    // The WRAPPED getService is the registering one — feed it so re-resolved
    // values land in the run's mask set.
    getService: wrappedDeps.getService,
    registry: deps.secretRegistry,
    runId,
    definition: automation.definition,
    resolverRef: deps.secretResolverRef,
    connectionStoreRef: deps.connectionStoreRef,
    logger: deps.logger,
  });
  // Action-config `secret()` fields (inline values extracted on save, or
  // `${{ secrets.NAME }}` references) are resolved per step, not through the
  // declared `secretEnv` / connection refs above, so re-resolve them too.
  const values = await collectDefinitionSecretValues({
    automationId: automation.id,
    definition: automation.definition,
    getActionSchema: (id) => deps.registries.actions.getAction(id)?.config.schema,
    getSecrets: () => wrappedDeps.getService(coreServices.secrets),
  });
  if (values.length > 0) deps.secretRegistry.register(runId, values);
}

/** Name of the durable queue we use for crash-safe delays. */
export const DELAY_QUEUE_NAME = "automation-delay";

/**
 * Job payload for a delay-resume queue message. The queue's `startDelay`
 * carries the timing; the payload tells the consumer which run to wake.
 */
export interface DelayResumeJob {
  runId: string;
  waitLockId: string;
}

/**
 * Name of the durable queue carrying a reactive `wait_until`'s single
 * timeout timer (reactive automation engine §7, §13.1). A `wait_until` is
 * now reactive: a relevant `ENTITY_CHANGED` wakes it (Stage 1 →
 * `checkWaitUntil`). This queue is NOT a re-check loop — it holds at most
 * one job per suspended wait, scheduled at the deadline, mirroring the
 * dwell timer pattern. On fire the consumer applies the timeout policy
 * (continue/fail) via `checkWaitUntil` (which also re-evaluates the
 * condition one last time).
 */
export const WAIT_TIMEOUT_QUEUE_NAME = "automation-wait-timeout";

/**
 * Job payload for a `wait_until` timeout timer. Carries the run + lock so
 * the consumer can re-evaluate one final time and apply the timeout policy.
 */
export interface WaitTimeoutJob {
  runId: string;
  waitLockId: string;
}

// ─── Public entry points ──────────────────────────────────────────────────

export interface DispatchTriggerArgs {
  automation: LoadedAutomation;
  triggerId: string;
  triggerEventId: string;
  payload: Record<string, unknown>;
  /**
   * Who/what caused the originating event. Persisted as part of the run's
   * scope snapshot and exposed to the automation as `trigger.actor`. Defaults
   * to the system actor when the caller has none.
   */
  actor?: Actor;
  contextKey: string | null;
  /** The delivery this run is for, see `automation_runs.dispatch_key`. */
  dispatchKey?: string;
  /** The service account, when the caller already looked it up. */
  runAs?: RunAsAccount;
}

/**
 * Dispatch a fresh trigger event for an automation.
 *
 * 1. Creates the `automation_runs` row
 * 2. Walks `definition.actions` sequentially
 * 3. Persists step state along the way
 * 4. Updates the run status to terminal on completion
 *
 * Returns the assigned `runId` plus the terminal status.
 */
export async function dispatchTrigger(
  deps: DispatchDeps,
  args: DispatchTriggerArgs,
): Promise<{ runId: string; status: string }> {
  const startedAt = new Date();
  const trigger = deps.registries.triggers.getTrigger(args.triggerEventId);
  // Before the run exists: a failed lookup then leaves the event to be
  // delivered again.
  const runAs =
    args.runAs ??
    (await resolveRunAsAccount({ deps, runAs: args.automation.runAs }));
  const refusal = await runAsRefusal({ deps, runAs, trigger, payload: args.payload });
  if (refusal) {
    // The run says why nothing happened, without the event it may not know.
    const runId = await deps.runStore.createRun({
      automationId: args.automation.id,
      triggerId: args.triggerId,
      triggerEventId: args.triggerEventId,
      triggerPayload: {},
      triggerPayloadVersion: trigger?.payloadVersion ?? 1,
      contextKey: null,
      dispatchKey: args.dispatchKey,
      subject: EMPTY_RUN_SUBJECT,
    });
    await deps.runStore.updateRunStatus(runId, "failed", refusal);
    return { runId, status: "failed" };
  }
  // The run's subject ("This run's system"), resolved once and stored with
  // the run: the trigger payload's `catalog.system` refs (an outcome
  // trigger's anchor, a system trigger's systemId), else empty.
  const subject = resolveRunSubject({ trigger, payload: args.payload });
  const scope = buildInitialScope({
    triggerId: args.triggerId,
    triggerEventId: args.triggerEventId,
    payload: args.payload,
    actor: args.actor,
    startedAt,
    subject,
  });
  // Make what earlier runs produced for this same context (e.g. the incident
  // opened when this Jira issue was created) referenceable as
  // `artifacts.<actionId>.*` from the first step on.
  await seedContextArtifacts({
    scope,
    deps,
    automationId: args.automation.id,
    contextKey: args.contextKey,
  });
  // Pre-resolve live health state into scope before any condition or
  // template evaluation (the engine is sync, so this is the only place
  // live state can be fetched). Before the run exists, like the lookup above:
  // a failed read of the account's access leaves the event to be delivered again.
  await enrichScopeWithState({
    scope,
    client: deps.healthStateProvider,
    logger: deps.logger,
    contextKey: args.contextKey,
    usesState: args.automation.definition.uses_state,
    transitionWindowMinutes: args.automation.definition.state_window_minutes,
    runAsAccess: runAs.access,
  });
  const runId = await deps.runStore.createRun({
    automationId: args.automation.id,
    triggerId: args.triggerId,
    triggerEventId: args.triggerEventId,
    triggerPayload: args.payload,
    triggerPayloadVersion: trigger?.payloadVersion ?? 1,
    contextKey: args.contextKey,
    dispatchKey: args.dispatchKey,
    subject,
  });

  const ctx: DispatchContext = {
    deps: withRunSecretCapture(deps, runId),
    run: {
      runId,
      automation: args.automation,
      triggerId: args.triggerId,
      triggerEventId: args.triggerEventId,
      contextKey: args.contextKey,
      startedAt,
    },
    payload: args.payload,
    scope,
    resuming: false,
    runAsAccess: runAs.access,
  };

  // Outcome conditions anywhere in the definition read their targets' state
  // here, for the same reason (see `enrichScopeWithOutcomes`).
  await enrichRunScopeWithOutcomes({
    scope: ctx.scope,
    deps,
    automation: args.automation,
  });

  // Initial scope snapshot — gives the stalled sweeper something to
  // work with even if we crash before the first step finishes.
  await deps.runStateStore.upsert({
    runId,
    scopeSnapshot: ctx.scope,
    lastActionPath: null,
  });

  const definition = args.automation.definition;
  const outcome = await walkSequence(
    definition.actions,
    ["actions"],
    ctx,
  );

  return await finalizeRun(ctx, outcome);
}

/**
 * Why a run may not start at all: its service account is gone, or there is none
 * and the event tells about something access is needed for. A run whose account
 * merely may not read the event never gets here (see `admitEvent`).
 */
async function runAsRefusal({
  deps,
  runAs,
  trigger,
  payload,
}: {
  deps: DispatchDeps;
  runAs: RunAsAccount;
  trigger: RegisteredTrigger | undefined;
  payload: Record<string, unknown>;
}): Promise<string | undefined> {
  if (runAs.state === "deleted") return RUN_AS_DELETED_ERROR;
  if (runAs.state === "found") return undefined;
  const problems = await eventReadProblems({
    deps,
    trigger,
    payload,
    entity: undefined,
    runAsAccess: undefined,
  });
  return problems.length > 0 ? RUN_AS_UNSET_ERROR : undefined;
}

/** End a run whose service account is gone: it must not go on as nobody. */
async function failForDeletedRunAs({
  deps,
  runId,
}: {
  deps: DispatchDeps;
  runId: string;
}): Promise<void> {
  for (const lock of await deps.runStore.findWaitLocksByRun(runId)) {
    await deps.runStore.deleteWaitLock(lock.id);
  }
  await deps.runStore.updateRunStatus(runId, "failed", RUN_AS_DELETED_ERROR);
  await deps.runStateStore.clear(runId);
}

export interface ResumeRunArgs {
  runId: string;
  automation: LoadedAutomation;
  /**
   * The suspended action's path (the wait_for_trigger or delay action).
   * Walking continues from the next sibling after this position,
   * unwinding nested containers as needed.
   */
  waitedAtPath: string;
  /**
   * The wait this resume ends. It is deleted only once everything that can fail
   * has been read, so a failed resume leaves the wait to be tried again; when it
   * is gone already, another resume was faster.
   */
  waitLockId?: string;
  /**
   * Optional payload of the event that satisfied the wait. Exposed to
   * downstream actions as `resume.payload`.
   */
  payload?: Record<string, unknown>;
  /**
   * When the wait was over: its timer ran out, or the event it waited for
   * happened. A run that is far too late ends instead (see `staleness.ts`).
   */
  dueAt?: Date;
  /** The service account, when the caller already looked it up. */
  runAs?: RunAsAccount;
}

/**
 * Resume a suspended run after a wait_for_trigger or delay satisfies.
 *
 * Loads the persisted scope snapshot, rebuilds the dispatch context,
 * and walks the action tree with a `resumeRemainder` pointing at the
 * suspended action — the walker skips ahead, treats the suspended
 * action as already complete, and continues with its successor.
 *
 * Supports arbitrary nesting through `choose` branches. `parallel` /
 * `repeat` suspensions are rejected (and never persisted in the first
 * place).
 */
export async function resumeRun(
  deps: DispatchDeps,
  args: ResumeRunArgs,
): Promise<{ status: string }> {
  const run = await deps.runStore.loadRun(args.runId);
  if (!run) throw new Error(`Cannot resume — run ${args.runId} not found`);

  // Only a `waiting` run may be resumed. A run that was cancelled (restart
  // mode / operator cancel) or already reached a terminal state must NEVER
  // be resurrected by a late wake (wakeWaitingRuns, delay-expiry sweep, a
  // racing queue job). Drop any stale wait lock for the run and return —
  // mirrors the guard `checkWaitUntil` already applies for `until` locks.
  if (run.status !== "waiting") {
    const stale = await deps.runStore.findWaitLocksByRun(args.runId);
    for (const lock of stale) {
      await deps.runStore.deleteWaitLock(lock.id);
    }
    deps.logger.debug(
      `resumeRun: run ${args.runId} is "${run.status}", not "waiting"; dropped ${stale.length} stale wait lock(s) and skipped resume`,
    );
    return { status: run.status };
  }

  if (args.dueAt && isTooLate({ since: args.dueAt })) {
    await expireRun({ deps, runId: args.runId, since: args.dueAt });
    return { status: "failed" };
  }

  const runAs =
    args.runAs ??
    (await resolveRunAsAccount({ deps, runAs: args.automation.runAs }));
  if (runAs.state === "deleted") {
    await failForDeletedRunAs({ deps, runId: args.runId });
    return { status: "failed" };
  }

  const waitedAt = parseActionPath(args.waitedAtPath);

  // Try to acquire the advisory lock so two resumers don't race.
  const lock = await deps.runStateStore.tryAdvisoryLock(args.runId);
  if (!lock) {
    deps.logger.debug(
      `resumeRun: another instance already holds the lock for run ${args.runId}; skipping`,
    );
    return { status: run.status };
  }

  try {
    if (args.waitLockId && !(await deps.runStore.loadWaitLock(args.waitLockId))) {
      return { status: run.status };
    }
    const persisted = await deps.runStateStore.load(args.runId);
    const scope = persisted?.scopeSnapshot
      ? { ...persisted.scopeSnapshot }
      : buildInitialScope({
          triggerId: run.triggerId,
          triggerEventId: run.triggerEventId,
          payload: run.triggerPayload,
          startedAt: run.startedAt,
          subject: run.subject ?? undefined,
        });
    if (args.payload !== undefined) {
      scope.resume = { payload: args.payload };
    }

    // Re-resolve live state on resume: the system may have changed during
    // the wait, so conditions after a wait must see current state, not
    // the snapshot taken at suspension time.
    await enrichScopeWithState({
      scope,
      client: deps.healthStateProvider,
      logger: deps.logger,
      contextKey: run.contextKey,
      usesState: args.automation.definition.uses_state,
      transitionWindowMinutes: args.automation.definition.state_window_minutes,
      runAsAccess: runAs.access,
    });
    await enrichRunScopeWithOutcomes({
      scope,
      deps,
      automation: args.automation,
    });

    if (args.waitLockId) await deps.runStore.deleteWaitLock(args.waitLockId);
    await deps.runStore.updateRunStatus(args.runId, "running");
    await deps.runStateStore.heartbeat(args.runId);

    const wrappedDeps = withRunSecretCapture(deps, args.runId);
    // Cross-pod mask re-seed: this pod may not be the one that resolved the
    // run's secrets, so re-populate its (empty) mask set from the declared
    // refs BEFORE walking / persisting — otherwise carried scope / artifact
    // values would persist unmasked here. See `reseed-run-secrets.ts`.
    await reseedRunMaskSet(deps, wrappedDeps, args.runId, args.automation);

    const ctx: DispatchContext = {
      deps: wrappedDeps,
      run: {
        runId: args.runId,
        automation: args.automation,
        triggerId: run.triggerId,
        triggerEventId: run.triggerEventId,
        contextKey: run.contextKey,
        startedAt: run.startedAt,
      },
      payload: run.triggerPayload,
      scope,
      resuming: true,
      runAsAccess: runAs.access,
    };

    // Drop the "actions" anchor before forwarding into the walker —
    // we always start a resume at the top-level actions list, so the
    // remainder is the rest of the suspended action's path.
    const remainder = waitedAt.slice(1);
    const outcome = await walkSequence(
      args.automation.definition.actions,
      ["actions"],
      ctx,
      { resumeRemainder: remainder },
    );

    return await finalizeRun(ctx, outcome);
  } finally {
    await lock.release();
  }
}

/**
 * Recover a stalled run. Loads from the durable snapshot, computes the
 * resume target as the next action after the last completed one, and
 * walks. The caller (`stalled-sweeper.ts`) holds the advisory lock for
 * us so a `resumeRun` racing against this one will skip cleanly.
 */
export async function recoverStalledRun(
  deps: DispatchDeps,
  args: { runId: string; automation: LoadedAutomation },
): Promise<{ status: string }> {
  const run = await deps.runStore.loadRun(args.runId);
  if (!run) throw new Error(`recoverStalledRun: run ${args.runId} not found`);
  if (run.status !== "running") {
    // Only genuinely-running runs are recoverable here. A `waiting` run is
    // owned by the wait-lock / queue resume paths; recovering it would
    // re-walk an intentional wait. (The sweeper now filters to `running`,
    // but guard here too so a direct caller can't resurrect a wait.)
    return { status: run.status };
  }

  // A live wait lock means this run is intentionally suspended (a wait the
  // status update may not yet reflect, or a racing path). Refuse rather
  // than from-top re-walk: re-running pre-wait actions has observable side
  // effects. The wait-lock / queue resume paths own this run.
  const existingLocks = await deps.runStore.findWaitLocksByRun(args.runId);
  if (existingLocks.length > 0) {
    deps.logger.debug(
      `recoverStalledRun: run ${args.runId} holds ${existingLocks.length} live wait lock(s); leaving it to the wait/resume paths`,
    );
    return { status: run.status };
  }

  const persisted = await deps.runStateStore.load(args.runId);
  if (!persisted) {
    // No snapshot — give up on this run rather than re-running from
    // scratch (it may have already had observable side effects).
    await deps.runStore.updateRunStatus(
      args.runId,
      "failed",
      "Stalled run had no persisted state; cannot safely recover",
    );
    await deps.runStateStore.clear(args.runId);
    return { status: "failed" };
  }
  if (isTooLate({ since: persisted.lastHeartbeatAt })) {
    await expireRun({ deps, runId: args.runId, since: persisted.lastHeartbeatAt });
    return { status: "failed" };
  }

  const runAs = await resolveRunAsAccount({
    deps,
    runAs: args.automation.runAs,
  });
  if (runAs.state === "deleted") {
    await failForDeletedRunAs({ deps, runId: args.runId });
    return { status: "failed" };
  }

  await deps.runStore.updateRunStatus(args.runId, "running");
  await deps.runStateStore.heartbeat(args.runId);

  const wrappedDeps = withRunSecretCapture(deps, args.runId);
  // Cross-pod mask re-seed (see `reseedRunMaskSet` in `resumeRun`): the
  // sweeper pod recovering this stalled run did not resolve its secrets, so
  // re-populate the mask set from the declared refs before re-walking.
  await reseedRunMaskSet(deps, wrappedDeps, args.runId, args.automation);

  const ctx: DispatchContext = {
    deps: wrappedDeps,
    run: {
      runId: args.runId,
      automation: args.automation,
      triggerId: run.triggerId,
      triggerEventId: run.triggerEventId,
      contextKey: run.contextKey,
      startedAt: run.startedAt,
    },
    payload: run.triggerPayload,
    scope: { ...persisted.scopeSnapshot },
    resuming: true,
    runAsAccess: runAs.access,
  };

  if (persisted.lastActionPath === null) {
    // Crashed before the first step finished — start from the top.
    const outcome = await walkSequence(
      args.automation.definition.actions,
      ["actions"],
      ctx,
    );
    return await finalizeRun(ctx, outcome);
  }

  const lastDone = parseActionPath(persisted.lastActionPath);
  if (lastDone.includes("parallel")) {
    // Stalled inside a parallel branch without a wait lock means we
    // lost branch concurrency state — we don't know which sibling
    // branches completed (side effects done) versus were still
    // running on the dead host. Rerunning the whole parallel would
    // double-fire completed branches; recovering one branch in
    // isolation would skip incomplete ones. Fail loudly so an
    // operator notices. (Intentional waits inside parallel branches
    // ride the wait-lock resume path, not this one — see
    // `sweepExpiredWaitLocks` and `wakeWaitingRuns`.)
    await deps.runStore.updateRunStatus(
      args.runId,
      "failed",
      `Stalled inside parallel branch at ${persisted.lastActionPath} — branch concurrency state lost; manual recovery required`,
    );
    await deps.runStateStore.clear(args.runId);
    return { status: "failed" };
  }
  // Mid-repeat-iteration stalls are safe: iterations are sequential
  // and the path tells us exactly which iteration's body to resume.

  const remainder = lastDone.slice(1);
  const outcome = await walkSequence(
    args.automation.definition.actions,
    ["actions"],
    ctx,
    { resumeRemainder: remainder },
  );
  return await finalizeRun(ctx, outcome);
}

/**
 * Outcome of a single `wait_until` re-check.
 *   - "resumed"      → condition satisfied (or timed-out-continue); the run
 *                      was resumed past the wait_until.
 *   - "failed"       → timed out with continue_on_timeout=false; run failed.
 *   - "still-waiting"→ not yet true and not timed out; caller re-enqueues.
 *   - "gone"         → lock/run/automation no longer valid; nothing to do.
 */
export type WaitUntilCheckOutcome =
  | "resumed"
  | "failed"
  | "still-waiting"
  | "gone";

/**
 * Re-enrich a suspended `wait_until`'s scope before re-evaluation so the
 * condition sees CURRENT state, not the value at suspension time. Three
 * sources, kind-aware:
 *
 *   1. Health — resolved via the RPC `healthStateProvider`
 *      (`enrichScopeWithState`), since the health aggregate is computed on
 *      read and not stored as a framework entity row. Sets the rich
 *      `scope.health.*` condition snapshot.
 *   2. Outcome conditions in the wait — their targets re-resolved and their
 *      members re-read through the durable entity `read`
 *      (`enrichRunScopeWithOutcomes`, `scope.outcomes.*`). A full re-read,
 *      because the target's membership may have changed too (a membership
 *      change wakes the wait through `wakeOutcomeWaits`).
 *   3. Every OTHER `state.<kind>.<id>` ref the wait depends on — resolved
 *      kind-agnostically through the entity store
 *      (`enrichScopeWithEntities` + `deps.entityResolverFor`), folding into
 *      `scope.state.<kind>.<id>.<field>`. The refs are statically extracted
 *      from the condition (concrete ids only — wildcards carry no id) PLUS
 *      the concrete `changedRef` that woke this wait (so a wildcard wait on a
 *      dynamic id still resolves the entity that actually changed).
 */
async function reEnrichWaitScope(args: {
  deps: DispatchDeps;
  scope: Record<string, unknown>;
  automation: LoadedAutomation;
  contextKey: string | null;
  condition: Condition;
  changedRef?: string;
  runAsAccess: RunAsAccess | undefined;
}): Promise<void> {
  const {
    deps,
    scope,
    automation,
    contextKey,
    condition,
    changedRef,
    runAsAccess,
  } = args;

  // Split the changed ref into its `${kind}:${id}` parts once — reused by
  // both the health-resolution injection below and the entity-ref collection.
  let changedKind: string | undefined;
  let changedId: string | undefined;
  if (changedRef) {
    const colon = changedRef.indexOf(":");
    if (colon > 0) {
      changedKind = changedRef.slice(0, colon);
      changedId = changedRef.slice(colon + 1);
    }
  }

  // 1. Health: the rich condition snapshot, RPC-resolved. Sets scope.health.*.
  //    A WILDCARD health wait (`health:*`) is woken by a concrete `health:sysX`
  //    whose id may be NEITHER the contextKey NOR in `uses_state`. The health
  //    aggregate is computed-on-read and is only resolved here for the systems
  //    we pass in, so without the changed id the wait re-evaluates against an
  //    empty `scope.health.systems[sysX]` and never resumes. Inject the changed
  //    system's concrete id so a wildcard wake always resolves the system that
  //    actually changed (deduped inside `enrichScopeWithState`).
  const usesState =
    changedKind === HEALTH_ENTITY_KIND && changedId && changedId !== "*"
      ? [...(automation.definition.uses_state ?? []), changedId]
      : automation.definition.uses_state;
  await enrichScopeWithState({
    scope,
    client: deps.healthStateProvider,
    logger: deps.logger,
    contextKey,
    usesState,
    transitionWindowMinutes: automation.definition.state_window_minutes,
    runAsAccess,
  });

  // 2. Outcome conditions in the wait: re-resolve their targets and state
  //    through the durable reads (membership may have changed too, so this
  //    is a full re-read, not just the entity that woke the wait).
  await enrichRunScopeWithOutcomes({
    scope,
    deps,
    automation,
    conditions: outcomeConditionsIn(condition).map((found) => found.body),
  });

  // 3. Kind-agnostic entity refs (entity-store-resolved). Collect the
  //    concrete refs the condition reads plus the changed ref, drop the
  //    health kind (already resolved above via the rich RPC path — excluding
  //    it here keeps health resolved exactly once per re-enrichment) and any
  //    wildcard (no concrete id).
  const refs: EntityRef[] = [];
  const seen = new Set<string>();
  const addRef = (kind: string, id: string) => {
    if (kind === HEALTH_ENTITY_KIND || id === "*" || id.length === 0) return;
    const key = `${kind}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({ kind, id });
  };
  for (const ref of extractWakeRefs(condition).refs) addRef(ref.kind, ref.id);
  if (changedKind && changedId) addRef(changedKind, changedId);
  if (refs.length === 0) return;

  await enrichScopeWithEntities({
    scope,
    logger: deps.logger,
    refs,
    resolverFor: (kind) => deps.entityResolverFor?.(kind),
    readRequirements: deps.entityReadRequirements,
    runAsAccess,
  });
}

/**
 * Re-check a suspended `wait_until`: re-enrich scope, evaluate the
 * condition, and either resume the run (satisfied or timeout-continue),
 * fail it (timeout-fail), or report "still waiting" so the caller
 * re-schedules another check.
 *
 * Read-only until it acts; `resumeRun` takes the per-run advisory lock so
 * a concurrent re-check / sweep can't double-resume. Idempotent: the lock
 * is deleted before resuming, so a duplicate check finds nothing.
 */
export async function checkWaitUntil(
  deps: DispatchDeps,
  args: {
    runId: string;
    waitLockId: string;
    automation: LoadedAutomation;
    /**
     * The `${kind}:${id}` ref of the change that woke this wait (Stage-2
     * `wake` job). Included in the re-enrichment so the changed entity is
     * always resolved into scope — essential for a wildcard wait whose
     * condition reads a dynamic id (the ref isn't statically extractable).
     */
    changedRef?: string;
    /** When that change happened: a late one does not continue the run. */
    changedAt?: Date;
  },
): Promise<WaitUntilCheckOutcome> {
  const lock = await deps.runStore.loadWaitLock(args.waitLockId);
  if (!lock || lock.kind !== "until" || !lock.waitConfig) return "gone";

  const run = await deps.runStore.loadRun(args.runId);
  if (!run) {
    await deps.runStore.deleteWaitLock(args.waitLockId);
    return "gone";
  }
  if (run.status !== "waiting") {
    // Already resumed / cancelled / terminal — drop the stale lock.
    await deps.runStore.deleteWaitLock(args.waitLockId);
    return "gone";
  }

  const runAs = await resolveRunAsAccount({
    deps,
    runAs: args.automation.runAs,
  });
  if (runAs.state === "deleted") {
    await failForDeletedRunAs({ deps, runId: args.runId });
    return "failed";
  }

  // Rebuild the scope from the snapshot + re-enrich live state so the
  // condition sees CURRENT state, not the value at suspension time.
  const persisted = await deps.runStateStore.load(args.runId);
  const scope = persisted?.scopeSnapshot
    ? { ...persisted.scopeSnapshot }
    : buildInitialScope({
        triggerId: run.triggerId,
        triggerEventId: run.triggerEventId,
        payload: run.triggerPayload,
        startedAt: run.startedAt,
        subject: run.subject ?? undefined,
      });
  await reEnrichWaitScope({
    deps,
    scope,
    automation: args.automation,
    contextKey: run.contextKey,
    condition: lock.waitConfig.condition,
    changedRef: args.changedRef,
    runAsAccess: runAs.access,
  });

  let satisfied = false;
  try {
    satisfied = evaluateCondition(
      lock.waitConfig.condition,
      scope as TemplateContext,
      deps.filters,
    );
  } catch (error) {
    deps.logger.warn(
      `wait_until re-check threw (treating as not-yet): ${extractErrorMessage(error)}`,
    );
  }

  const timedOut =
    lock.timeoutAt !== null && lock.timeoutAt.getTime() <= Date.now();

  if (satisfied || (timedOut && lock.waitConfig.continueOnTimeout)) {
    const { status } = await resumeRun(deps, {
      runId: args.runId,
      waitLockId: args.waitLockId,
      automation: args.automation,
      waitedAtPath: lock.actionPath,
      // The wait was over at its deadline, whatever happened since.
      dueAt: (timedOut ? lock.timeoutAt : undefined) ?? args.changedAt,
      runAs,
    });
    return status === "failed" ? "failed" : "resumed";
  }

  if (timedOut) {
    // continue_on_timeout = false → fail the run.
    await deps.runStore.deleteWaitLock(args.waitLockId);
    await deps.runStore.updateRunStatus(
      args.runId,
      "failed",
      `wait_until timed out after waiting for its condition`,
    );
    await deps.runStateStore.clear(args.runId);
    return "failed";
  }

  return "still-waiting";
}

// ─── Run finalization ─────────────────────────────────────────────────────

async function finalizeRun(
  ctx: DispatchContext,
  outcome: SequenceOutcome,
): Promise<{ runId: string; status: string }> {
  let status: "success" | "failed" | "waiting";
  let errorMessage: string | undefined;
  switch (outcome.kind) {
    case "completed": {
      status = "success";
      break;
    }
    case "stopped": {
      status = outcome.error ? "failed" : "success";
      errorMessage = outcome.reason;
      break;
    }
    case "suspended": {
      status = "waiting";
      break;
    }
  }
  await ctx.deps.runStore.updateRunStatus(
    ctx.run.runId,
    status,
    errorMessage,
  );
  // Terminal runs drop their durable state. Suspended runs keep it so
  // resumption has the scope to work with — but we must NOT clobber
  // `lastActionPath`: the suspending action already checkpointed its real
  // path, and a crash recovery needs that to resume from the wait rather
  // than re-walking from actions[0] (which would re-fire pre-wait side
  // effects). Omit it so the existing checkpoint survives.
  await (status === "waiting" ? ctx.deps.runStateStore.upsert({
      runId: ctx.run.runId,
      scopeSnapshot: ctx.scope,
    }) : ctx.deps.runStateStore.clear(ctx.run.runId));
  return { runId: ctx.run.runId, status };
}

// ─── Sequence walker ──────────────────────────────────────────────────────

interface WalkOptions {
  /**
   * When set, walking starts in resume mode. The first segment of
   * `resumeRemainder` is an index into the sequence we should skip
   * ahead to. After processing the resume target, walking continues
   * normally.
   */
  resumeRemainder?: ActionPath;
}

async function walkSequence(
  actions: ReadonlyArray<Action>,
  basePath: ActionPath,
  ctx: DispatchContext,
  options: WalkOptions = {},
): Promise<SequenceOutcome> {
  const remainder = options.resumeRemainder;

  if (remainder !== undefined) {
    if (remainder.length === 0) {
      // Caller targeted this exact sequence's slot. Nothing more to
      // skip; walk everything normally.
      return await walkSequence(actions, basePath, ctx);
    }
    const targetIndex = remainder[0];
    if (typeof targetIndex !== "number") {
      throw new TypeError(
        `Resume path corrupt at ${basePath.join(".")}: expected numeric index, got ${String(
          targetIndex,
        )}`,
      );
    }

    for (const [i, action] of actions.entries()) {
      if (i < targetIndex) continue;
      const path: ActionPath = [...basePath, i];

      if (i === targetIndex) {
        if (remainder.length === 1) {
          // The action at this index is the suspended one. It already
          // ran; mark a synthetic step note (operators see it as
          // "resumed") and move past.
          ctx.deps.logger.debug(
            `Resume target reached at ${formatActionPath(path)} — continuing past`,
          );
          continue;
        }
        // Descend into the container at this index with the deeper
        // remainder so the choose handler (etc.) can route correctly.
        const outcome = await executeAction(action, path, ctx, {
          resumeRemainder: remainder.slice(1),
        });
        const propagated = propagate(outcome, action.continue_on_error, ctx, path);
        if (propagated.terminal) return propagated.terminal;
        continue;
      }

      // After the resume target we walk normally — no more remainder.
      const outcome = await executeAction(action, path, ctx);
      const propagated = propagate(outcome, action.continue_on_error, ctx, path);
      if (propagated.terminal) return propagated.terminal;
    }
    return { kind: "completed" };
  }

  for (const [i, action] of actions.entries()) {
    const path: ActionPath = [...basePath, i];
    const outcome = await executeAction(action, path, ctx);
    const propagated = propagate(outcome, action.continue_on_error, ctx, path);
    if (propagated.terminal) return propagated.terminal;
  }
  return { kind: "completed" };
}

/**
 * Project a single step's outcome onto the enclosing sequence's
 * outcome. Returns `{ terminal: undefined }` to mean "keep walking".
 */
function propagate(
  outcome: StepOutcome,
  continueOnError: boolean | undefined,
  ctx: DispatchContext,
  path: ActionPath,
): { terminal?: SequenceOutcome } {
  if (outcome.kind === "stopped") {
    return { terminal: outcome };
  }
  if (outcome.kind === "failed") {
    if (continueOnError) {
      ctx.deps.logger.warn(
        `Action ${formatActionPath(path)} failed but continue_on_error=true: ${outcome.error}`,
      );
      return {};
    }
    return {
      terminal: { kind: "stopped", reason: outcome.error, error: true },
    };
  }
  if (outcome.kind === "suspended") {
    return {
      terminal: { kind: "suspended", suspendingStepId: outcome.stepId },
    };
  }
  return {};
}

// ─── Action dispatch (per kind) ───────────────────────────────────────────

interface ExecuteOptions {
  /** Forwarded into container actions during resume. */
  resumeRemainder?: ActionPath;
}

async function executeAction(
  action: Action,
  path: ActionPath,
  ctx: DispatchContext,
  options: ExecuteOptions = {},
): Promise<StepOutcome> {
  const kind = detectActionKind(action);

  // `enabled: false` → record a skip, no work.
  if (action.enabled === false) {
    await recordSkipStep(ctx, path, action, kind, "disabled");
    return { kind: "skipped", reason: "disabled" };
  }

  switch (kind) {
    case "action": {
      return await executeProviderAction(action as ProviderAction, path, ctx);
    }
    case "choose": {
      return await executeChoose(
        action as ChooseInput,
        path,
        ctx,
        options.resumeRemainder,
      );
    }
    case "parallel": {
      return await executeParallel(
        action as ParallelInput,
        path,
        ctx,
        options.resumeRemainder,
      );
    }
    case "delay": {
      return await executeDelay(action as DelayInput, path, ctx);
    }
    case "repeat": {
      return await executeRepeat(
        action as RepeatInput,
        path,
        ctx,
        options.resumeRemainder,
      );
    }
    case "variables": {
      return await executeVariables(action as VariablesInput, path, ctx);
    }
    case "condition": {
      return await executeConditionGuard(action as ConditionGuardInput, path, ctx);
    }
    case "stop": {
      return await executeStop(action as StopInput, path, ctx);
    }
    case "wait_for_trigger": {
      return await executeWaitForTrigger(
        action as WaitForTriggerInput,
        path,
        ctx,
      );
    }
    case "wait_until": {
      return await executeWaitUntil(action as WaitUntilInput, path, ctx);
    }
    case "sequence": {
      return await executeSequence(
        action as SequenceInput,
        path,
        ctx,
        options.resumeRemainder,
      );
    }
    case "find_artifact": {
      return await executeFindArtifact(action as FindArtifactInput, path, ctx);
    }
    case "close_artifact": {
      return await executeCloseArtifact(action as CloseArtifactInput, path, ctx);
    }
    case "set_subject": {
      return await executeSetSubject(action as SetSubjectInput, path, ctx);
    }
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function templateContext(ctx: DispatchContext): TemplateContext {
  return ctx.scope as TemplateContext;
}

/**
 * Project the dispatch scope into the {@link ActionRunScope} handed to an
 * action's `execute`. The internal `variables` key is normalized to the
 * public contract name `vars`, and the trigger identity (`id`, `event`,
 * `actor`) is projected so scripts can branch on which trigger fired and who
 * caused it.
 */
function actionRunScope(ctx: DispatchContext): ActionRunScope {
  const scope = ctx.scope as {
    trigger?: {
      id?: unknown;
      event?: unknown;
      actor?: unknown;
      payload?: unknown;
    };
    artifacts?: unknown;
    variables?: unknown;
    repeat?: { index?: unknown; item?: unknown };
  };
  const trigger = scope.trigger;
  const event = typeof trigger?.event === "string" ? trigger.event : "";
  const result: ActionRunScope = {
    trigger: {
      id: typeof trigger?.id === "string" ? trigger.id : "",
      event,
      actor: isActor(trigger?.actor) ? trigger.actor : SYSTEM_ACTOR,
      payload: coerceRecord(trigger?.payload),
    },
    artifacts: coerceRecord(scope.artifacts),
    vars: coerceRecord(scope.variables),
  };
  if (scope.repeat && typeof scope.repeat.index === "number") {
    result.repeat = { index: scope.repeat.index, item: scope.repeat.item };
  }
  return result;
}

/** Narrow an unknown scope value to a string-keyed record (else `{}`). */
function coerceRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Structural check that a scope value is a usable {@link Actor}. */
function isActor(value: unknown): value is Actor {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.type === "string" && typeof candidate.id === "string"
  );
}

async function recordSkipStep(
  ctx: DispatchContext,
  path: ActionPath,
  action: Action,
  kind: ActionKind,
  reason: string,
): Promise<void> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: kind,
    providerActionId:
      kind === "action" ? (action as ProviderAction).action : null,
  });
  await ctx.deps.runStore.updateStep(stepId, {
    status: "skipped",
    errorMessage: reason,
  });
}

/**
 * Persist a scope snapshot + heartbeat after a step completes. Called
 * after every successful or terminal-non-failure outcome so the stalled
 * sweeper can resume cleanly.
 */
async function checkpoint(
  ctx: DispatchContext,
  lastDonePath: ActionPath,
): Promise<void> {
  await ctx.deps.runStateStore.upsert({
    runId: ctx.run.runId,
    scopeSnapshot: ctx.scope,
    lastActionPath: formatActionPath(lastDonePath),
  });
}

// ─── Primitive: `action` (provider call) ─────────────────────────────────

async function executeProviderAction(
  action: ProviderAction,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const registry = ctx.deps.registries.actions;
  const registered = registry.getAction(action.action);

  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "action",
    providerActionId: action.action,
  });

  if (!registered) {
    const error = `Unknown action "${action.action}" — not registered by any plugin.`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: error,
    });
    return { kind: "failed", error };
  }

  // Enforce the action's declared access rules against the run's `runAs`
  // service account BEFORE doing any work. Integration actions resolve
  // credentials through a TRUSTED service (not the bounded `rpcClient`), so this
  // is the only place their authorization is checked - without it, merely being
  // able to author an automation would let it act on any integration.
  const authzError = checkActionAccess(registered, ctx);
  if (authzError) {
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: authzError,
    });
    return { kind: "failed", error: authzError };
  }

  let renderedConfig: unknown;
  try {
    renderedConfig = renderConfig({
      config: action.config,
      jsonSchema: registered.configJsonSchema,
      context: templateContext(ctx),
      filters: ctx.deps.filters,
    });
  } catch (error) {
    const message = `Failed to render config: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  // Migrate-then-validate (assume-v1-on-read): stored configs are
  // unversioned, so the runtime migration chain runs before validation —
  // a config that picked up a now-removed key (e.g. `sandbox`) is migrated
  // away rather than failing the run. Validation is lenient here (unknown
  // keys stripped, and a value above a limit tightened since the automation was
  // saved still runs); the editor path uses the strict variant.
  let parsedConfig: Awaited<ReturnType<typeof registered.config.parse>>;
  try {
    parsedConfig = await registered.config.parseStoredAssumingV1({ rawData: renderedConfig });
  } catch (error) {
    const message = `Config validation failed: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  // Resolve the config's `secret()` fields right before execute: an extracted
  // inline value from the internal store, a `${{ secrets.NAME }}` reference
  // through the active backend. Resolved values join the run's mask set FIRST,
  // so any output that echoes them is masked before it is persisted. A secret
  // that cannot resolve fails the step (never sends the marker / reference).
  try {
    const inflated = await inflateActionConfigSecrets({
      automationId: ctx.run.automation.id,
      schema: registered.config.schema,
      config: parsedConfig as Record<string, unknown>,
      getSecrets: () => ctx.deps.getService(coreServices.secrets),
    });
    if (inflated.values.length > 0) {
      ctx.deps.secretRegistry?.register(ctx.run.runId, inflated.values);
    }
    parsedConfig = inflated.config as typeof parsedConfig;
  } catch (error) {
    const message = `Could not resolve a secret in this step's config: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  const consumed = await resolveConsumedArtifacts(
    ctx,
    registered.consumes ?? [],
    registered.ownerPluginId,
  );

  let result: Awaited<ReturnType<typeof registered.execute>>;
  try {
    result = await registered.execute({
      config: parsedConfig,
      consumedArtifacts: consumed,
      scope: actionRunScope(ctx),
      runId: ctx.run.runId,
      automationId: ctx.run.automation.id,
      contextKey: ctx.run.contextKey,
      logger: ctx.deps.logger,
      getService: ctx.deps.getService,
      rpcClient: await resolveRunRpcClient(ctx),
      runAs: ctx.run.automation.runAs,
      runAsAccess: ctx.runAsAccess,
    });
  } catch (error) {
    const message = extractErrorMessage(error);
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  if (!result.ok) {
    const message =
      actionErrorMessage({ error: result.error }) ??
      "action returned success=false";
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
      ...(typeof result.error === "object"
        ? {
            resultPayload: {
              errorCode: result.error.code,
              retryable: result.error.retryable,
            },
          }
        : {}),
    });
    return { kind: "failed", error: message };
  }

  // Every artifact the step produced: the primary one (`produces`) and any
  // further ones (`alsoProduces`, returned in `artifacts`). Each is validated
  // against its own type BEFORE it is recorded or exposed.
  const produced: Array<{
    typeId: string;
    data: unknown;
    key: string | undefined;
  }> = [];
  if (registered.produces && result.artifact !== undefined) {
    produced.push({
      typeId: registered.produces,
      data: result.artifact,
      key: result.artifactKey,
    });
  }
  for (const extra of result.artifacts ?? []) {
    const typeId = `${registered.ownerPluginId}.${extra.type.id}`;
    const declared =
      typeId === registered.produces ||
      (registered.alsoProduces ?? []).includes(typeId);
    if (!declared) {
      const message = `Action "${action.action}" returned an artifact of type ${typeId} it does not declare in produces / alsoProduces.`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    produced.push({ typeId, data: extra.data, key: extra.key });
  }

  if (produced.length > 0) {
    // Producers MUST have an id (enforced by validate-definition). Guard
    // defensively so a malformed definition fails loud rather than via a
    // non-null assertion.
    if (!action.id) {
      const message = `Action "${action.action}" produces an artifact but has no id; it cannot be referenced as artifacts.<id>.<name>`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    for (const item of produced) {
      // An artifact its own type rejects is an action bug, and a later
      // consumer must be able to trust the shape it reads.
      const checked = checkProducedArtifact({
        artifactTypes: ctx.deps.registries.artifactTypes,
        actionId: registered.qualifiedId,
        artifactType: item.typeId,
        data: item.data,
      });
      if (!checked.ok) {
        await ctx.deps.runStore.updateStep(stepId, {
          status: "failed",
          errorMessage: checked.error,
        });
        return { kind: "failed", error: checked.error };
      }
      const artifactType = ctx.deps.registries.artifactTypes.getArtifactType(
        item.typeId,
      );
      const lifecycle = artifactType?.lifecycle;
      const recorded = await ctx.deps.artifactStore.record({
        automationId: ctx.run.automation.id,
        runId: ctx.run.runId,
        stepId,
        actionId: action.id,
        artifactType: item.typeId,
        data: checked.data,
        schemaVersion: artifactType?.schema.version ?? 1,
        contextKey: ctx.run.contextKey,
        key: resolveArtifactKey({
          explicit: item.key,
          scope: ctx.scope,
          contextKey: ctx.run.contextKey,
        }),
        lifecycleEntity: lifecycleEntityOf({ lifecycle, data: checked.data }),
      });
      await closeIfEntityAlreadyDone({ ctx, lifecycle, artifact: recorded });
      // The local artifact name is the registered type's own id
      // (e.g. `integration-jira.issue` → `issue`).
      bindArtifact({
        scope: ctx.scope,
        actionId: action.id,
        localName: localArtifactName(ctx.deps, item.typeId),
        data: item.data,
        ref: { artifactId: recorded.id, automationId: recorded.automationId },
      });
    }
  }

  await ctx.deps.runStore.updateStep(stepId, {
    status: "success",
    resultPayload: {
      externalId: result.externalId,
      ...(result.externalUrl === undefined
        ? {}
        : { externalUrl: result.externalUrl }),
    },
  });
  await checkpoint(ctx, path);
  return { kind: "ok" };
}

// ─── Primitive: `choose` ─────────────────────────────────────────────────

async function executeChoose(
  action: ChooseInput,
  path: ActionPath,
  ctx: DispatchContext,
  resumeRemainder?: ActionPath,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "choose",
    providerActionId: null,
  });

  // Resume path inside a choose looks like ["choose", branchIdx, "sequence", ...].
  if (resumeRemainder !== undefined && resumeRemainder.length > 0) {
    if (resumeRemainder[0] !== "choose") {
      throw new Error(
        `Resume path corrupt at ${formatActionPath(path)}: expected "choose", got ${JSON.stringify(
          resumeRemainder[0],
        )}`,
      );
    }
    const branchIdx = resumeRemainder[1];
    if (typeof branchIdx !== "number") {
      throw new TypeError(
        `Resume path corrupt at ${formatActionPath(path)}: expected branch index`,
      );
    }
    if (resumeRemainder[2] !== "sequence") {
      throw new Error(
        `Resume path corrupt at ${formatActionPath(path)}: expected "sequence", got ${JSON.stringify(
          resumeRemainder[2],
        )}`,
      );
    }
    const inner = resumeRemainder.slice(3);
    const branch = action.choose[branchIdx];
    if (!branch) {
      const message = `Resume target choose[${branchIdx}] no longer exists in this automation definition`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    const outcome = await walkSequence(
      branch.sequence,
      [...path, "choose", branchIdx, "sequence"],
      ctx,
      { resumeRemainder: inner },
    );
    await ctx.deps.runStore.updateStep(stepId, {
      status: groupStatus(outcome),
      resultPayload: { resumedBranch: branchIdx },
      errorMessage: outcome.kind === "stopped" && outcome.error ? outcome.reason : undefined,
    });
    if (outcome.kind === "completed") await checkpoint(ctx, path);
    return sequenceToStep(outcome);
  }

  // Normal first-time execution: evaluate `when`s in order.
  for (const [i, branch] of action.choose.entries()) {
    let take: boolean;
    try {
      take = evaluateCondition(
        branch.when,
        templateContext(ctx),
        ctx.deps.filters,
      );
    } catch (error) {
      if (error instanceof NoSubjectStopError) {
        await ctx.deps.runStore.updateStep(stepId, {
          status: "success",
          resultPayload: { stopped: error.message },
        });
        return { kind: "stopped", reason: error.message, error: false };
      }
      const message = `Failed to evaluate choose[${i}].when: ${extractErrorMessage(error)}`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    if (take) {
      const outcome = await walkSequence(
        branch.sequence,
        [...path, "choose", i, "sequence"],
        ctx,
      );
      await ctx.deps.runStore.updateStep(stepId, {
        status: groupStatus(outcome),
        resultPayload: { matchedBranch: i },
        errorMessage: outcome.kind === "stopped" && outcome.error ? outcome.reason : undefined,
      });
      if (outcome.kind === "completed") await checkpoint(ctx, path);
      return sequenceToStep(outcome);
    }
  }

  if (action.else && action.else.length > 0) {
    const outcome = await walkSequence(
      action.else,
      [...path, "else"],
      ctx,
    );
    await ctx.deps.runStore.updateStep(stepId, {
      status: groupStatus(outcome),
      resultPayload: { matchedBranch: "else" },
      errorMessage: outcome.kind === "stopped" && outcome.error ? outcome.reason : undefined,
    });
    if (outcome.kind === "completed") await checkpoint(ctx, path);
    return sequenceToStep(outcome);
  }

  await ctx.deps.runStore.updateStep(stepId, {
    status: "success",
    resultPayload: { matchedBranch: null },
  });
  await checkpoint(ctx, path);
  return { kind: "ok" };
}

// ─── Primitive: `parallel` ───────────────────────────────────────────────

/**
 * Per-branch terminal outcome shape persisted in the parallel step's
 * `result_payload.branchOutcomes`. Resumption reads this to know which
 * branches still need work and which have already completed (or
 * failed) — so resuming one branch doesn't re-execute the others.
 */
interface StoredBranchOutcome {
  status: "completed" | "stopped" | "failed" | "suspended";
  reason?: string;
  error?: boolean;
}

function outcomeToStored(outcome: SequenceOutcome): StoredBranchOutcome {
  if (outcome.kind === "completed") return { status: "completed" };
  if (outcome.kind === "suspended") return { status: "suspended" };
  return {
    status: outcome.error ? "failed" : "stopped",
    reason: outcome.reason,
    error: outcome.error,
  };
}

async function executeParallel(
  action: ParallelInput,
  path: ActionPath,
  ctx: DispatchContext,
  resumeRemainder?: ActionPath,
): Promise<StepOutcome> {
  if (resumeRemainder !== undefined && resumeRemainder.length > 0) {
    return await resumeParallel(action, path, ctx, resumeRemainder);
  }

  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "parallel",
    providerActionId: null,
  });

  // Walk every branch concurrently. Promise.all resolves when each
  // branch has reached a terminal outcome (completed / failed / stopped
  // / suspended). A branch reaching "suspended" means its inner
  // wait_for_trigger or delay wrote a wait-lock — the parallel keeps
  // the rest of the branch outcomes around and itself suspends.
  const promises = action.parallel.map(async (a, i) =>
    walkSequence([a], [...path, "parallel", i], ctx),
  );
  const outcomes = await Promise.all(promises);

  const branchOutcomes: Record<string, StoredBranchOutcome> = {};
  for (const [i, o] of outcomes.entries()) {
    branchOutcomes[String(i)] = outcomeToStored(o);
  }
  await ctx.deps.runStore.updateStep(stepId, {
    status: outcomes.some((o) => o.kind === "suspended") ? "waiting" : "running",
    resultPayload: { branchOutcomes },
  });
  return await finalizeParallel(action, ctx, stepId, branchOutcomes, path);
}

async function resumeParallel(
  action: ParallelInput,
  path: ActionPath,
  ctx: DispatchContext,
  resumeRemainder: ActionPath,
): Promise<StepOutcome> {
  if (resumeRemainder[0] !== "parallel") {
    throw new Error(
      `Resume path corrupt at ${formatActionPath(path)}: expected "parallel", got ${JSON.stringify(
        resumeRemainder[0],
      )}`,
    );
  }
  const branchIdx = resumeRemainder[1];
  if (typeof branchIdx !== "number") {
    throw new TypeError(
      `Resume path corrupt at ${formatActionPath(path)}: expected numeric branch index`,
    );
  }
  const inner = resumeRemainder.slice(2);

  const branch = action.parallel[branchIdx];
  if (!branch) {
    const message = `Resume target parallel[${branchIdx}] no longer exists in this automation definition`;
    const stepId = await ctx.deps.runStore.createStep({
      runId: ctx.run.runId,
      actionPath: formatActionPath(path),
      actionId: action.id ?? null,
      actionKind: "parallel",
      providerActionId: null,
    });
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  const existing = await ctx.deps.runStore.findStepByPath(
    ctx.run.runId,
    formatActionPath(path),
  );
  if (!existing) {
    const message = `Cannot resume parallel at ${formatActionPath(path)} — original step record missing`;
    return { kind: "failed", error: message };
  }
  const stepId = existing.id;
  const branchOutcomes: Record<string, StoredBranchOutcome> = {
    ...(existing.resultPayload?.branchOutcomes as
      | Record<string, StoredBranchOutcome>
      | undefined),
  };

  // Walk only the suspended branch. The walker enters resume mode for
  // exactly this branch; other branches' side effects already happened
  // before the original suspension and must not re-execute.
  const outcome = await walkSequence(
    [branch],
    [...path, "parallel", branchIdx],
    ctx,
    { resumeRemainder: inner },
  );
  branchOutcomes[String(branchIdx)] = outcomeToStored(outcome);
  await ctx.deps.runStore.updateStep(stepId, {
    status: Object.values(branchOutcomes).some(
      (o) => o.status === "suspended",
    )
      ? "waiting"
      : "running",
    resultPayload: { branchOutcomes },
  });

  return await finalizeParallel(action, ctx, stepId, branchOutcomes, path);
}

/**
 * Aggregate the per-branch outcome map into a single step outcome.
 * Any still-suspended branch means the parallel itself stays
 * suspended; any failure (without `continue_on_error`) fails it; else
 * it completes.
 */
async function finalizeParallel(
  action: ParallelInput,
  ctx: DispatchContext,
  stepId: string,
  branchOutcomes: Record<string, StoredBranchOutcome>,
  path: ActionPath,
): Promise<StepOutcome> {
  const stillSuspended = action.parallel.some(
    (_, i) => branchOutcomes[String(i)]?.status === "suspended",
  );
  if (stillSuspended) {
    return { kind: "suspended", stepId };
  }

  const failures = action.parallel
    .map((_, i) => branchOutcomes[String(i)])
    .filter((o): o is StoredBranchOutcome => o !== undefined)
    .filter((o) => o.status === "failed");
  if (failures.length > 0 && !action.continue_on_error) {
    const reason = failures[0]!.reason;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: reason,
    });
    return { kind: "failed", error: reason ?? "parallel branch failed" };
  }

  await ctx.deps.runStore.updateStep(stepId, { status: "success" });
  await checkpoint(ctx, path);
  return { kind: "ok" };
}

// ─── Primitive: `delay` (queue-backed) ───────────────────────────────────

async function executeDelay(
  action: DelayInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "delay",
    providerActionId: null,
  });

  let seconds: number;
  if ("seconds" in action.delay) {
    seconds = action.delay.seconds;
  } else {
    const rendered = renderExpression(
      action.delay.template,
      templateContext(ctx),
      ctx.deps.filters,
    );
    const n = typeof rendered === "number" ? rendered : Number(rendered);
    if (!Number.isFinite(n) || n < 0) {
      const message = `delay template evaluated to invalid duration: ${String(rendered)}`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    seconds = Math.floor(n);
  }

  const timeoutAt = new Date(Date.now() + seconds * 1000);
  const waitLockId = await ctx.deps.runStore.createWaitLock({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    kind: "delay",
    eventId: `@@delay:${ctx.run.runId}:${formatActionPath(path)}`,
    contextKey: null,
    filterTemplate: null,
    timeoutAt,
  });

  // Persist scope BEFORE we suspend so a sweeper / queue resume can
  // load it without racing the step write below.
  await checkpoint(ctx, path);

  const queue = ctx.deps.queueManager.getQueue<DelayResumeJob>(DELAY_QUEUE_NAME);
  await queue.enqueue(
    { data: { runId: ctx.run.runId, waitLockId }, options: { startDelay: seconds, jobId: `${ctx.run.runId}:${waitLockId}` } },
  );

  await ctx.deps.runStore.updateStep(stepId, {
    status: "waiting",
    resultPayload: { sleepSeconds: seconds, waitLockId, queueBacked: true },
  });
  return { kind: "suspended", stepId };
}

// ─── Primitive: `repeat` ─────────────────────────────────────────────────

const DEFAULT_MAX_ITERATIONS = 1000;

async function executeRepeat(
  action: RepeatInput,
  path: ActionPath,
  ctx: DispatchContext,
  resumeRemainder?: ActionPath,
): Promise<StepOutcome> {
  // Resume path: walk the suspended iteration first, then continue
  // with the remaining iterations per the loop mode.
  if (resumeRemainder !== undefined && resumeRemainder.length > 0) {
    return await resumeRepeat(action, path, ctx, resumeRemainder);
  }

  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "repeat",
    providerActionId: null,
  });

  // For for_each: cache the list on the step so a resume sees the
  // same iteration order even if downstream actions mutated the
  // expression source.
  let forEachList: unknown[] | undefined;
  if ("for_each" in action.repeat) {
    const evaluated = renderExpression(
      action.repeat.for_each,
      templateContext(ctx),
      ctx.deps.filters,
    );
    if (!Array.isArray(evaluated)) {
      const message = `repeat.for_each expression did not evaluate to an array: ${String(evaluated)}`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    forEachList = evaluated;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "running",
      resultPayload: { forEachList },
    });
  }

  return await runRepeatLoop(action, path, ctx, stepId, 0, forEachList);
}

async function resumeRepeat(
  action: RepeatInput,
  path: ActionPath,
  ctx: DispatchContext,
  resumeRemainder: ActionPath,
): Promise<StepOutcome> {
  if (resumeRemainder[0] !== "repeat") {
    throw new Error(
      `Resume path corrupt at ${formatActionPath(path)}: expected "repeat", got ${JSON.stringify(
        resumeRemainder[0],
      )}`,
    );
  }
  const iterIdx = resumeRemainder[1];
  if (typeof iterIdx !== "number") {
    throw new TypeError(
      `Resume path corrupt at ${formatActionPath(path)}: expected numeric iteration index`,
    );
  }
  if (resumeRemainder[2] !== "sequence") {
    throw new Error(
      `Resume path corrupt at ${formatActionPath(path)}: expected "sequence", got ${JSON.stringify(
        resumeRemainder[2],
      )}`,
    );
  }
  const inner = resumeRemainder.slice(3);

  const existing = await ctx.deps.runStore.findStepByPath(
    ctx.run.runId,
    formatActionPath(path),
  );
  if (!existing) {
    return {
      kind: "failed",
      error: `Cannot resume repeat at ${formatActionPath(path)} — original step record missing`,
    };
  }
  const stepId = existing.id;
  const forEachList =
    (existing.resultPayload?.forEachList as unknown[] | undefined) ??
    undefined;

  // Build the iteration-N child scope (matches the original execution
  // so repeat.item / repeat.index resolve correctly during the
  // resumed sequence walk).
  const item =
    forEachList === undefined ? undefined : forEachList[iterIdx];
  const childScope = withRepeatContext(ctx.scope, {
    index: iterIdx,
    ...(item === undefined ? {} : { item }),
  });
  const childCtx = { ...ctx, scope: childScope };

  const iterOutcome = await walkSequence(
    action.repeat.sequence,
    [...path, "repeat", iterIdx, "sequence"],
    childCtx,
    { resumeRemainder: inner },
  );
  if (iterOutcome.kind !== "completed") {
    // Iteration didn't finish — propagate (suspended re-suspends the
    // repeat, stopped/failed terminates the loop).
    await ctx.deps.runStore.updateStep(stepId, {
      status: iterOutcome.kind === "suspended" ? "waiting" : "failed",
      resultPayload: { iterations: iterIdx, forEachList },
      errorMessage:
        iterOutcome.kind === "stopped" ? iterOutcome.reason : undefined,
    });
    return sequenceToStep(iterOutcome);
  }

  // Continue the loop from the next iteration.
  return await runRepeatLoop(action, path, ctx, stepId, iterIdx + 1, forEachList);
}

/**
 * Drive iterations from `startIter` forward. Used by both fresh
 * execution (start = 0) and resume (start = N+1 after iteration N
 * resumes to completion).
 */
async function runRepeatLoop(
  action: RepeatInput,
  path: ActionPath,
  ctx: DispatchContext,
  stepId: string,
  startIter: number,
  forEachList: unknown[] | undefined,
): Promise<StepOutcome> {
  const repeat = action.repeat;
  let iterationsRun = startIter;
  let outcome: SequenceOutcome = { kind: "completed" };

  if ("count" in repeat) {
    for (let i = startIter; i < repeat.count; i += 1) {
      const childScope = withRepeatContext(ctx.scope, { index: i });
      outcome = await walkSequence(
        repeat.sequence,
        [...path, "repeat", i, "sequence"],
        { ...ctx, scope: childScope },
      );
      iterationsRun = i + 1;
      if (outcome.kind !== "completed") break;
    }
  } else if ("for_each" in repeat) {
    if (!forEachList) {
      // Should never happen — fresh execution and resume both set this
      // — but guard so we fail loud instead of silently iterating zero.
      const message = `repeat at ${formatActionPath(path)} resumed without a cached for_each list`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    for (let i = startIter; i < forEachList.length; i += 1) {
      const childScope = withRepeatContext(ctx.scope, {
        index: i,
        item: forEachList[i],
      });
      outcome = await walkSequence(
        repeat.sequence,
        [...path, "repeat", i, "sequence"],
        { ...ctx, scope: childScope },
      );
      iterationsRun = i + 1;
      if (outcome.kind !== "completed") break;
    }
  } else if ("while" in repeat) {
    const max = repeat.max_iterations ?? DEFAULT_MAX_ITERATIONS;
    let i = startIter;
    while (i < max) {
      const childScope = withRepeatContext(ctx.scope, { index: i });
      const childCtx = { ...ctx, scope: childScope };
      let cond: boolean;
      try {
        cond = evaluateCondition(
          repeat.while,
          templateContext(childCtx),
          ctx.deps.filters,
        );
      } catch {
        cond = false;
      }
      if (!cond) break;
      outcome = await walkSequence(
        repeat.sequence,
        [...path, "repeat", i, "sequence"],
        childCtx,
      );
      i += 1;
      iterationsRun = i;
      if (outcome.kind !== "completed") break;
    }
  } else {
    const max = repeat.max_iterations ?? DEFAULT_MAX_ITERATIONS;
    let i = startIter;
    while (i < max) {
      const childScope = withRepeatContext(ctx.scope, { index: i });
      const childCtx = { ...ctx, scope: childScope };
      outcome = await walkSequence(
        repeat.sequence,
        [...path, "repeat", i, "sequence"],
        childCtx,
      );
      i += 1;
      iterationsRun = i;
      if (outcome.kind !== "completed") break;
      let done: boolean;
      try {
        done = evaluateCondition(
          repeat.until,
          templateContext(childCtx),
          ctx.deps.filters,
        );
      } catch {
        done = false;
      }
      if (done) break;
    }
  }

  await ctx.deps.runStore.updateStep(stepId, {
    status: groupStatus(outcome),
    resultPayload: { iterations: iterationsRun, forEachList },
    errorMessage: outcome.kind === "stopped" && outcome.error ? outcome.reason : undefined,
  });
  if (outcome.kind === "completed") await checkpoint(ctx, path);
  return sequenceToStep(outcome);
}

// ─── Primitive: `variables` ───────────────────────────────────────────────

async function executeVariables(
  action: VariablesInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "variables",
    providerActionId: null,
  });

  const rendered: Record<string, unknown> = {};
  try {
    for (const [k, v] of Object.entries(action.variables)) {
      rendered[k] =
        typeof v === "string"
          ? renderString(v, templateContext(ctx), ctx.deps.filters)
          : renderValue(v, templateContext(ctx), ctx.deps.filters);
    }
  } catch (error) {
    const message = `Failed to render variables: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  ctx.scope = extendVariables(ctx.scope, rendered);
  await ctx.deps.runStore.updateStep(stepId, {
    status: "success",
    resultPayload: { defined: Object.keys(rendered) },
  });
  await checkpoint(ctx, path);
  return { kind: "ok" };
}

// ─── Primitive: `condition` (guard) ──────────────────────────────────────

async function executeConditionGuard(
  action: ConditionGuardInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "condition",
    providerActionId: null,
  });

  let pass: boolean;
  // One instant for the `time` clock and the recorded explanation.
  const evaluatedAt = new Date();
  try {
    // The raw scope gives the authoritative verdict; tracing (below) only
    // ever runs afterwards to explain a failure.
    pass = evaluateCondition(
      action.condition,
      templateContext(ctx),
      ctx.deps.filters,
      { now: evaluatedAt },
    );
  } catch (error) {
    if (error instanceof NoSubjectStopError) {
      await ctx.deps.runStore.updateStep(stepId, {
        status: "success",
        resultPayload: { stopped: error.message },
      });
      return { kind: "stopped", reason: error.message, error: false };
    }
    const message = `Failed to evaluate condition: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }

  if (pass) {
    await ctx.deps.runStore.updateStep(stepId, { status: "success" });
    await checkpoint(ctx, path);
    return { kind: "ok" };
  }
  // Record what the guard read so a finished run is explained as the step
  // saw it (the run scope itself is dropped at terminal status).
  const trace = traceFailedCondition({
    condition: action.condition,
    scope: ctx.scope,
    filters: ctx.deps.filters,
    evaluatedAt,
  });
  if (trace.mismatch) {
    ctx.deps.logger.warn(
      `Condition step ${formatActionPath(path)} (run ${ctx.run.runId}): ${trace.mismatch}; its recorded values are flagged traceMismatch.`,
    );
  }
  await ctx.deps.runStore.updateStep(stepId, {
    status: "failed",
    errorMessage: CONDITION_GATE_MESSAGE,
    resultPayload: { [CONDITION_READ_KEY]: trace.record },
  });
  return { kind: "stopped", reason: CONDITION_GATE_MESSAGE, error: false };
}

// ─── Primitive: `set_subject` ─────────────────────────────────────────────

/**
 * Change which systems the run is about ("This run's system"). The before
 * and after subject are recorded as the step's result (the run trace) and
 * the new subject is stored on the run row; later outcome conditions on the
 * run's system read it (see `applyRunSubject`).
 */
async function executeSetSubject(
  action: SetSubjectInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "set_subject",
    providerActionId: null,
  });
  const resolution = resolveSetSubject({
    config: action.set_subject,
    scope: ctx.scope,
    filters: ctx.deps.filters,
    definition: ctx.run.automation.definition,
    ...setSubjectLookups(ctx.deps),
  });
  if ("problem" in resolution) {
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: resolution.problem,
    });
    return { kind: "failed", error: resolution.problem };
  }
  try {
    const change = await applyRunSubject({
      ctx,
      subject: resolution.subject,
      mode: action.set_subject.mode ?? "replace",
    });
    await ctx.deps.runStore.updateStep(stepId, {
      status: "success",
      resultPayload: {
        subject: {
          before: change.before,
          after: change.after,
          source: resolution.source,
          mode: action.set_subject.mode ?? "replace",
        },
      },
    });
  } catch (error) {
    const message = `Failed to set this run's systems: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }
  await checkpoint(ctx, path);
  return { kind: "ok" };
}

// ─── Artifact lifecycle at record time ───────────────────────────────────

/**
 * Close a just-recorded lifecycle artifact whose entity is ALREADY done (the
 * entity change that ends it may have been handled before the insert
 * committed). One read through the kind's plugin `read`; fail-open: a read
 * error leaves the artifact open for the entity-change closer.
 */
async function closeIfEntityAlreadyDone({
  ctx,
  lifecycle,
  artifact,
}: {
  ctx: DispatchContext;
  lifecycle: ArtifactLifecycle | undefined;
  artifact: PersistedArtifact;
}): Promise<void> {
  if (!lifecycle || artifact.lifecycleEntity === null) return;
  const read = ctx.deps.entityResolverFor?.(lifecycle.entityKind);
  const entityId = artifact.data[lifecycle.idField];
  if (!read || typeof entityId !== "string") return;
  try {
    const states = await read([entityId]);
    // Only an entity that EXISTS in a final state closes it here: a miss
    // right after the producing action created the entity is more likely a
    // read lag than a deletion (a real deletion arrives as a tombstone change).
    const state = states[entityId];
    if (state !== undefined && lifecycle.isClosed(state)) {
      await ctx.deps.artifactStore.close({
        artifactId: artifact.id,
        automationId: artifact.automationId,
      });
    }
  } catch (error) {
    ctx.deps.logger.warn(
      `Could not check whether ${lifecycle.entityKind} ${entityId} is already done; its artifact stays open until the entity changes: ${extractErrorMessage(error)}`,
    );
  }
}

// ─── Primitive: `find_artifact` ──────────────────────────────────────────

/**
 * Look up the newest artifact of one type (this automation, every readable
 * automation, or one named automation; optionally by key and state) and bind
 * it to `artifacts.<id>.<localName>`. A search that matches nothing unbinds
 * that reference (so `{{ artifacts.<id>.<localName> }}` is empty) and still
 * succeeds. What was searched and what matched is the step's result.
 */
async function executeFindArtifact(
  action: FindArtifactInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "find_artifact",
    providerActionId: null,
  });
  const fail = async (message: string): Promise<StepOutcome> => {
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  };
  const config = action.find_artifact;
  if (!action.id) {
    return fail("find_artifact needs an id: the match is read as artifacts.<id>.<name>.");
  }
  const artifactType = ctx.deps.registries.artifactTypes.getArtifactType(config.type);
  if (!artifactType) {
    return fail(`Artifact type "${config.type}" is not registered on this instance.`);
  }
  const keys = resolveFindArtifactKeys({
    key: config.key,
    scope: ctx.scope,
    filters: ctx.deps.filters,
  });
  if ("problem" in keys) return fail(keys.problem);
  const runAs = ctx.run.automation.runAs;
  const source = await resolveFindArtifactSource({
    from: config.from ?? "this_automation",
    ownAutomationId: ctx.run.automation.id,
    // Fails closed: no run-as account or no resolver reads no other automation.
    readScope: async () =>
      runAs && ctx.deps.artifactReadScopeFor
        ? ctx.deps.artifactReadScopeFor(runAs)
        : { kind: "ids", ids: [] },
  });
  if ("problem" in source) return fail(source.problem);
  const state = config.state ?? "open";

  let match: PersistedArtifact | undefined;
  try {
    match = await ctx.deps.artifactStore.findLatest({
      artifactType: config.type,
      source: source.source,
      keys: keys.keys,
      state,
    });
  } catch (error) {
    return fail(`Failed to search artifacts: ${extractErrorMessage(error)}`);
  }

  const localName = artifactType.id;
  if (match) {
    bindArtifact({
      scope: ctx.scope,
      actionId: action.id,
      localName,
      data: await migrateStoredArtifactData({
        artifactTypes: ctx.deps.registries.artifactTypes,
        artifact: match,
      }),
      ref: { artifactId: match.id, automationId: match.automationId },
    });
  } else {
    unbindArtifact({ scope: ctx.scope, actionId: action.id, localName });
  }
  const result: FindArtifactStepResult = {
    search: {
      type: config.type,
      source: source.description,
      keys: keys.keys ?? null,
      keyDescription: keys.description,
      state,
    },
    match: match
      ? {
          artifactId: match.id,
          automationId: match.automationId,
          runId: match.runId,
          key: match.key,
          createdAt: match.createdAt.toISOString(),
          closed: match.closedAt !== null,
        }
      : null,
    boundTo: `artifacts.${action.id}.${localName}`,
  };
  await ctx.deps.runStore.updateStep(stepId, {
    status: "success",
    resultPayload: { find: result },
  });
  await checkpoint(ctx, path);
  return { kind: "ok" };
}

// ─── Primitive: `close_artifact` ─────────────────────────────────────────

const CLOSE_ARTIFACT_REF =
  /^\s*\{\{\s*artifacts\.([A-Za-z_]\w*)(?:\.([A-Za-z_][\w-]*))?\s*\}\}\s*$/;

/**
 * Close an artifact of THIS automation named by a template
 * (`{{ artifacts.<step id>.<name> }}`). Not set in this run, or already
 * closed: a no-op success with the reason recorded. Another automation's
 * artifact (bound by a cross-automation find) is never closed here.
 */
async function executeCloseArtifact(
  action: CloseArtifactInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "close_artifact",
    providerActionId: null,
  });
  const finish = async (result: CloseArtifactStepResult): Promise<StepOutcome> => {
    await ctx.deps.runStore.updateStep(stepId, {
      status: "success",
      resultPayload: { close: result },
    });
    await checkpoint(ctx, path);
    return { kind: "ok" };
  };
  const match = CLOSE_ARTIFACT_REF.exec(action.close_artifact.artifact);
  if (!match) {
    const message = `close_artifact.artifact must name an artifact, like {{ artifacts.<step id>.<name> }}; got "${action.close_artifact.artifact}".`;
    await ctx.deps.runStore.updateStep(stepId, { status: "failed", errorMessage: message });
    return { kind: "failed", error: message };
  }
  const actionId = match[1]!;
  const typeOfStep = artifactTypeOfActionId({
    definition: ctx.run.automation.definition,
    actionId,
    ...setSubjectLookups(ctx.deps),
  });
  const localName =
    match[2] ?? (typeOfStep ? localArtifactName(ctx.deps, typeOfStep) : undefined);
  const row = localName
    ? artifactRowOf({ scope: ctx.scope, actionId, localName })
    : undefined;
  if (!row) {
    return finish({
      artifactId: null,
      closed: false,
      reason: `artifacts.${actionId}${localName ? `.${localName}` : ""} is not set in this run, so there is nothing to close.`,
    });
  }
  if (row.automationId !== ctx.run.automation.id) {
    return finish({
      artifactId: row.artifactId,
      closed: false,
      reason: "The artifact belongs to another automation; an automation only closes its own artifacts.",
    });
  }
  try {
    const closed = await ctx.deps.artifactStore.close({
      artifactId: row.artifactId,
      automationId: row.automationId,
    });
    return finish(
      closed
        ? { artifactId: row.artifactId, closed: true }
        : { artifactId: row.artifactId, closed: false, reason: "The artifact was already closed." },
    );
  } catch (error) {
    const message = `Failed to close the artifact: ${extractErrorMessage(error)}`;
    await ctx.deps.runStore.updateStep(stepId, { status: "failed", errorMessage: message });
    return { kind: "failed", error: message };
  }
}

// ─── Primitive: `stop` ───────────────────────────────────────────────────

async function executeStop(
  action: StopInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "stop",
    providerActionId: null,
  });
  await ctx.deps.runStore.updateStep(stepId, {
    status: "success",
    resultPayload: { reason: action.stop.reason, error: action.stop.error },
  });
  return {
    kind: "stopped",
    reason: action.stop.reason,
    error: action.stop.error,
  };
}

// ─── Primitive: `wait_for_trigger` ───────────────────────────────────────

async function executeWaitForTrigger(
  action: WaitForTriggerInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "wait_for_trigger",
    providerActionId: null,
  });

  const timeoutAt = action.wait_for_trigger.timeout_seconds
    ? new Date(Date.now() + action.wait_for_trigger.timeout_seconds * 1000)
    : null;

  const contextKey =
    action.wait_for_trigger.context_key === undefined
      ? ctx.run.contextKey
      : renderString(
          action.wait_for_trigger.context_key,
          templateContext(ctx),
          ctx.deps.filters,
        );

  await ctx.deps.runStore.createWaitLock({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    kind: "trigger",
    eventId: action.wait_for_trigger.event,
    contextKey,
    filterTemplate: action.wait_for_trigger.filter ?? null,
    timeoutAt,
  });

  // Persist scope before suspending so the resume path has it.
  await checkpoint(ctx, path);

  await ctx.deps.runStore.updateStep(stepId, { status: "waiting" });
  return { kind: "suspended", stepId };
}

// ─── Primitive: `wait_until` ─────────────────────────────────────────────

/**
 * Suspend the run until a condition becomes true, with an optional
 * timeout. Unlike `wait_for_trigger` (wait for a named event), `wait_until`
 * is REACTIVE (reactive automation engine §7): the engine statically
 * extracts the `state.*` refs the condition reads (§8.3), persists a
 * `kind: "until"` wait lock plus one wake-index row per ref (§8.1), and
 * suspends with NO active job and NO polling. A relevant `ENTITY_CHANGED`
 * wakes it (Stage 1 → `checkWaitUntil` re-evaluates the full condition and
 * resumes if it now holds).
 *
 * Fast path: if the condition is ALREADY true against the current
 * (enriched) scope, continue inline without suspending.
 *
 * Timeout: a single durable timer job at `timeoutAt` (NOT a re-check loop)
 * applies the continue/fail policy. When ref extraction is wholly
 * indeterminate (no concrete-or-wildcard ref) AND there is no timeout, the
 * wait could never wake — we log at `warn` so it is never silent (§8.3).
 */
async function executeWaitUntil(
  action: WaitUntilInput,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "wait_until",
    providerActionId: null,
  });

  const cfg = action.wait_until;

  // Fast path — already satisfied. Evaluate against the current scope
  // (enriched at run start / resume). Errors are treated as "not yet".
  let satisfied = false;
  try {
    satisfied = evaluateCondition(
      cfg.condition,
      templateContext(ctx),
      ctx.deps.filters,
    );
  } catch (error) {
    ctx.deps.logger.debug(
      `wait_until initial eval threw (treating as not-yet): ${extractErrorMessage(error)}`,
    );
  }
  if (satisfied) {
    await ctx.deps.runStore.updateStep(stepId, {
      status: "success",
      resultPayload: { satisfied: true, immediate: true },
    });
    return { kind: "ok" };
  }

  const continueOnTimeout = cfg.continue_on_timeout ?? true;
  const timeoutAt = cfg.timeout_seconds
    ? new Date(Date.now() + cfg.timeout_seconds * 1000)
    : null;

  // Static reference extraction → wake-index dependency refs (§8.3).
  const extracted = extractWakeRefs(cfg.condition, {
    outcomeEntityKind: (outcomeId) =>
      ctx.deps.outcomeConditions?.outcomes.getOutcome(outcomeId)?.entityKind,
  });
  const wakeRefs = extracted.refs.map((ref) => refToString(ref));

  if (extracted.indeterminate && wakeRefs.length === 0) {
    // The condition reads live state but no concrete-or-wildcard ref could
    // be derived: the wait can only ever be released by the timeout timer.
    // Never silent (§8.3, §12).
    if (timeoutAt) {
      ctx.deps.logger.warn(
        `wait_until at ${formatActionPath(path)} (run ${ctx.run.runId}): could not extract any state ref from the condition; relying on the timeout timer only — it will not wake on state changes.`,
      );
    } else {
      ctx.deps.logger.warn(
        `wait_until at ${formatActionPath(path)} (run ${ctx.run.runId}): could not extract any state ref AND no timeout is set; this wait will never wake. Add a timeout or a concrete state.* reference.`,
      );
    }
  }

  const waitLockId = await ctx.deps.runStore.createWaitLockWithWakeRefs({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    // Synthetic marker — reactive `until` locks aren't woken by named events.
    eventId: `@@until:${ctx.run.runId}:${formatActionPath(path)}`,
    contextKey: ctx.run.contextKey,
    timeoutAt,
    waitConfig: {
      condition: cfg.condition,
      continueOnTimeout,
    },
    wakeRefs,
  });

  // Persist scope before suspending so the wake re-check rebuilds it.
  await checkpoint(ctx, path);

  // Re-evaluate-on-registration guard (reactive automation engine §17).
  // The condition was checked above (fast path), THEN the wait lock + its
  // wake-index rows were committed. A relevant `ENTITY_CHANGED` landing in
  // that arm window is routed by Stage 1 against the just-now-visible lock,
  // but if the change committed BEFORE our wake rows were visible, Stage 1
  // found no lock and enqueued no wake job — a lost wakeup. For a no-timeout
  // wait nothing would ever re-check it (the sweeper filters `isNotNull
  // (timeoutAt)`), so the run would stall permanently. Guard against this by
  // re-evaluating ONCE against freshly re-enriched scope now that the lock is
  // armed: any change that landed during the window is now observable. If the
  // condition already holds, drop the lock (its wake-index rows cascade) and
  // continue the current walk inline. Idempotent: the lock delete + the
  // per-run advisory lock taken by any concurrent wake/resume path serialize
  // this with a racing Stage-2 wake (whichever deletes the lock first wins;
  // the loser sees `gone`).
  let armedSatisfied = false;
  try {
    await reEnrichWaitScope({
      deps: ctx.deps,
      scope: ctx.scope,
      automation: ctx.run.automation,
      contextKey: ctx.run.contextKey,
      condition: cfg.condition,
      runAsAccess: ctx.runAsAccess,
    });
    armedSatisfied = evaluateCondition(
      cfg.condition,
      templateContext(ctx),
      ctx.deps.filters,
    );
  } catch (error) {
    ctx.deps.logger.debug(
      `wait_until arm-window re-eval threw (treating as not-yet): ${extractErrorMessage(error)}`,
    );
  }
  if (armedSatisfied) {
    await ctx.deps.runStore.deleteWaitLock(waitLockId);
    await ctx.deps.runStore.updateStep(stepId, {
      status: "success",
      resultPayload: { satisfied: true, armWindow: true },
    });
    return { kind: "ok" };
  }

  // Single durable timeout timer (NOT a poll loop). Only armed when a
  // deadline exists; otherwise the wait is purely event-driven.
  if (timeoutAt) {
    const queue = ctx.deps.queueManager.getQueue<WaitTimeoutJob>(
      WAIT_TIMEOUT_QUEUE_NAME,
    );
    await queue.enqueue(
      { data: { runId: ctx.run.runId, waitLockId }, options: {
        startDelay: Math.max(
          Math.ceil((timeoutAt.getTime() - Date.now()) / 1000),
          0,
        ),
        jobId: `${ctx.run.runId}:${waitLockId}:timeout`,
      } },
    );
  }

  await ctx.deps.runStore.updateStep(stepId, {
    status: "waiting",
    resultPayload: {
      waitLockId,
      wakeRefs,
      timeoutAt: timeoutAt?.toISOString(),
    },
  });
  return { kind: "suspended", stepId };
}

// ─── Helpers ─────────────────────────────────────────────────────────────

// ─── Primitive: `sequence` ───────────────────────────────────────────────

/**
 * Wrap an ordered list of actions as a single Action. Walking semantics
 * are identical to walking a top-level `actions:` list — including
 * suspension propagation and resume support.
 *
 * Primary use case: providing multi-action branches inside `parallel`.
 * Resume routing through `sequence` consumes `["sequence", innerIdx, …]`
 * from the remainder.
 */
async function executeSequence(
  action: SequenceInput,
  path: ActionPath,
  ctx: DispatchContext,
  resumeRemainder?: ActionPath,
): Promise<StepOutcome> {
  const stepId = await ctx.deps.runStore.createStep({
    runId: ctx.run.runId,
    actionPath: formatActionPath(path),
    actionId: action.id ?? null,
    actionKind: "sequence",
    providerActionId: null,
  });

  let outcome: SequenceOutcome;
  if (resumeRemainder !== undefined && resumeRemainder.length > 0) {
    if (resumeRemainder[0] !== "sequence") {
      throw new Error(
        `Resume path corrupt at ${formatActionPath(path)}: expected "sequence", got ${JSON.stringify(
          resumeRemainder[0],
        )}`,
      );
    }
    const inner = resumeRemainder.slice(1);
    outcome = await walkSequence(
      action.sequence,
      [...path, "sequence"],
      ctx,
      { resumeRemainder: inner },
    );
  } else {
    outcome = await walkSequence(
      action.sequence,
      [...path, "sequence"],
      ctx,
    );
  }

  await ctx.deps.runStore.updateStep(stepId, {
    status: groupStatus(outcome),
    errorMessage: outcome.kind === "stopped" && outcome.error ? outcome.reason : undefined,
  });
  if (outcome.kind === "completed") await checkpoint(ctx, path);
  return sequenceToStep(outcome);
}

/**
 * The status of a step that holds other steps. A run ended on purpose inside
 * it (a condition, or a stop without an error) is not a failure of the group.
 */
function groupStatus(outcome: SequenceOutcome): "success" | "waiting" | "failed" {
  if (outcome.kind === "suspended") return "waiting";
  return outcome.kind === "stopped" && outcome.error ? "failed" : "success";
}

function sequenceToStep(seq: SequenceOutcome): StepOutcome {
  if (seq.kind === "completed") return { kind: "ok" };
  if (seq.kind === "suspended") {
    return { kind: "suspended", stepId: seq.suspendingStepId };
  }
  if (seq.error) {
    return { kind: "failed", error: seq.reason ?? "stopped with error" };
  }
  return { kind: "stopped", reason: seq.reason };
}
