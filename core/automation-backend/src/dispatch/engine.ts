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
 *      any run whose heartbeat is older than the threshold, takes it
 *      over, and resumes from the snapshot.
 *
 *   2. **Horizontal scaling.** All trigger subscriptions use
 *      `mode: "work-queue"` so exactly one instance processes a given
 *      trigger event. Every execution owns its run through a lease on
 *      the run's state row (`execution.ts`): it renews the lease while it
 *      works, checks it before each step, and stops when the run was
 *      canceled or taken over. A wake that finds the run executing leaves
 *      its mark on the wait lock; the execution picks it up when it
 *      suspends.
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
import { migrateTriggerPayload } from "./trigger-payload-version";
import { expireRun, isTooLate } from "./staleness";
import {
  assertOwned,
  checkpoint,
  dropWaitLocks,
  endRun,
  iterationKey,
  newExecution,
  RunHaltedError,
  storedScopeAt,
  templateContext,
  withHeartbeat,
} from "./execution";
import { RUN_STALE_AFTER_MS } from "./run-state-store";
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
  extractErrorMessage,
  SYSTEM_ACTOR,
  type Actor,
} from "@checkstack/common";
import type {
  TemplateContext,
} from "@checkstack/template-engine";

import { actionErrorMessage, lifecycleEntityOf, type ArtifactLifecycle, type RegisteredAction, type RegisteredTrigger, type RunAsAccess } from "@checkstack/automation-backend-api";
import type { PersistedArtifact } from "../artifact-store";
import {
  artifactRowOf,
  bindArtifact,
  type FindArtifactSourceResolution,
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
  renderSeconds,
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
  actionRunScope,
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
  entityOfPayload,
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
  type LoadedRun,
  type LoadedWaitLock,
  type QueuedRun,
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
      `Automation "${ctx.run.automation.name}" has no service account (runAs) assigned; assign one before it can run.`,
      { cause: { automationId: ctx.run.automation.id } },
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

/** Name of the durable queue that runs a failed step again. */
export const STEP_RETRY_QUEUE_NAME = "automation-step-retry";

/** Name of the durable queue we use for crash-safe delays. */
export const DELAY_QUEUE_NAME = "automation-delay";

/**
 * Job payload for a delay-resume (or step-retry) queue message. The queue's `startDelay`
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
  /** The dwell this run is for, see `RunStore.createRun`. */
  dwellId?: string;
  /** The service account, when the caller already looked it up. */
  runAs?: RunAsAccount;
  /**
   * Why the event cannot start anything: the automation's own setup does not
   * evaluate. A failed run is recorded that says so.
   */
  problem?: string;
}

/** A run that is ready to start: everything that can fail to be read was read. */
export interface PreparedRun {
  /** Insert the run. Short, so it can happen under the concurrency lock. */
  create: () => Promise<string>;
  /** Insert the run as waiting for the run before it (`queued` mode). */
  enqueue: () => Promise<string>;
  /** Insert the run as skipped, saying why. */
  skip: (args: { reason: string }) => Promise<string>;
  /** Execute the created run until it ends or suspends. */
  execute: (args: { runId: string }) => Promise<{ runId: string; status: string }>;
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
  const prepared = await prepareRun(deps, args);
  return await prepared.execute({ runId: await prepared.create() });
}

/**
 * The reads of {@link dispatchTrigger}. Nothing exists yet when one fails, so
 * the event is delivered again.
 */
export async function prepareRun(
  deps: DispatchDeps,
  args: DispatchTriggerArgs,
): Promise<PreparedRun> {
  const startedAt = new Date();
  const trigger = deps.registries.triggers.getTrigger(args.triggerEventId);
  // Before the run exists: a failed lookup then leaves the event to be
  // delivered again.
  const runAs =
    args.runAs ??
    (await resolveRunAsAccount({ deps, runAs: args.automation.runAs }));
  const refusal = await runAsRefusal({ deps, runAs, trigger, payload: args.payload });
  const problem = refusal ?? args.problem;
  if (problem) {
    // The run says why nothing happened, without an event it may not know.
    const create = () =>
      deps.runStore.createRun({
        automationId: args.automation.id,
        triggerId: args.triggerId,
        triggerEventId: args.triggerEventId,
        triggerPayload: refusal ? {} : args.payload,
        triggerPayloadVersion: trigger?.payloadVersion ?? 1,
        contextKey: refusal ? null : args.contextKey,
        dispatchKey: args.dispatchKey,
        dwellId: args.dwellId,
        subject: EMPTY_RUN_SUBJECT,
      });
    return {
      create,
      // A run that only records a problem never waits and is never skipped.
      enqueue: create,
      skip: create,
      execute: async ({ runId }) => {
        await deps.runStore.updateRunStatus(runId, "failed", problem);
        return { runId, status: "failed" };
      },
    };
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
  // live state can be fetched).
  await enrichScopeWithState({
    scope,
    client: deps.healthStateProvider,
    logger: deps.logger,
    contextKey: args.contextKey,
    usesState: args.automation.definition.uses_state,
    transitionWindowMinutes: args.automation.definition.state_window_minutes,
    runAsAccess: runAs.access,
  });
  // Outcome conditions anywhere in the definition read their targets' state
  // here, for the same reason (see `enrichScopeWithOutcomes`).
  await enrichRunScopeWithOutcomes({
    scope,
    deps,
    automation: args.automation,
  });
  const execution = newExecution({ rootScope: scope });
  const runInput = {
    automationId: args.automation.id,
    triggerId: args.triggerId,
    triggerEventId: args.triggerEventId,
    triggerPayload: args.payload,
    triggerPayloadVersion: trigger?.payloadVersion ?? 1,
    contextKey: args.contextKey,
    dispatchKey: args.dispatchKey,
    dwellId: args.dwellId,
    subject,
  };
  return {
    create: () =>
      deps.runStore.createRun({
        ...runInput,
        initialState: { owner: execution.owner, scopeSnapshot: scope },
      }),
    enqueue: () =>
      deps.runStore.createRun({
        ...runInput,
        queued: {
          actor: args.actor ?? SYSTEM_ACTOR,
          runAsApplicationId: args.automation.runAs,
        },
      }),
    skip: ({ reason }) => deps.runStore.createRun({ ...runInput, skipped: reason }),
    execute: ({ runId }) =>
      executeRun({
        deps,
        ctx: {
          deps: withRunSecretCapture(deps, runId),
          run: {
            runId,
            automation: args.automation,
            triggerId: args.triggerId,
            triggerEventId: args.triggerEventId,
            contextKey: args.contextKey,
            startedAt,
          },
          execution,
          payload: args.payload,
          scope,
          resuming: false,
          runAsAccess: runAs.access,
        },
      }),
  };
}

/**
 * Start a run that waited (`queued` mode). `claim` turns it from waiting into
 * running and is short, so it happens under the concurrency lock; `execute`
 * reads the live state as of now and walks the actions. Undefined when the run
 * no longer waits. A pod that dies in between leaves a running run with its
 * state, which the stalled sweeper continues.
 */
export async function claimQueuedRun(
  deps: DispatchDeps,
  { automation, run }: { automation: LoadedAutomation; run: QueuedRun },
): Promise<{ execute: () => Promise<void> } | undefined> {
  const startedAt = new Date();
  const trigger = deps.registries.triggers.getTrigger(run.triggerEventId);
  // Stored at arrival; an upgrade may have moved the schema on since.
  const payload = await migrateTriggerPayload({
    triggers: deps.registries.triggers,
    eventId: run.triggerEventId,
    payload: run.triggerPayload,
    storedVersion: run.triggerPayloadVersion,
  });
  const scope = buildInitialScope({
    triggerId: run.triggerId,
    triggerEventId: run.triggerEventId,
    payload,
    actor: run.queuedEvent?.actor,
    startedAt,
    subject: run.subject ?? undefined,
  });
  // What the run before it produced is what this one builds on.
  await seedContextArtifacts({
    scope,
    deps,
    automationId: automation.id,
    contextKey: run.contextKey,
  });
  const owner = crypto.randomUUID();
  const claimed = await deps.runStore.claimQueuedRun({
    runId: run.id,
    startedAt,
    triggerPayload: payload,
    triggerPayloadVersion: trigger?.payloadVersion ?? run.triggerPayloadVersion,
    initialState: { owner, scopeSnapshot: scope },
  });
  if (!claimed) return;
  const started = { ...run, status: "running", startedAt, triggerPayload: payload };
  return {
    execute: () => executeClaimedRun({ deps, automation, run: started, owner, trigger }),
  };
}

async function executeClaimedRun({
  deps,
  automation,
  run,
  owner,
  trigger,
}: {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  run: QueuedRun;
  owner: string;
  trigger: RegisteredTrigger | undefined;
}): Promise<void> {
  const runId = run.id;
  const runAs = await resolveRunAsAccount({ deps, runAs: automation.runAs });
  const payload = run.triggerPayload;
  const refusal = await runAsRefusal({ deps, runAs, trigger, payload });
  if (refusal) {
    await endRun({ deps, runId, status: "failed", errorMessage: refusal });
    return;
  }
  // Admitted at arrival for that account; another one must be able to read it too.
  if (
    runAs.state === "found" &&
    automation.runAs !== run.queuedEvent?.runAsApplicationId
  ) {
    const problems = await eventReadProblems({
      deps,
      trigger,
      payload,
      entity: await entityOfPayload({ deps, trigger, payload }),
      runAsAccess: runAs.access,
    });
    if (problems.length > 0) {
      await endRun({
        deps,
        runId,
        status: "failed",
        errorMessage: `The service account may not read the event this run waited with: ${problems.join(" ")}`,
      });
      return;
    }
  }
  const ctx = await openExecution({ deps, run, automation, owner, runAs });
  if (!ctx) return;
  await executeRun({ deps, ctx: { ...ctx, resuming: false } });
}

/**
 * Walk the run and record how it ended. An error that is not a step's own
 * failure ends the run as failed: a run must never stay `running` with nobody
 * executing it.
 */
async function executeRun({
  deps,
  ctx,
  resumeRemainder,
}: {
  /** The deps the context's (secret-capturing) ones were made from. */
  deps: DispatchDeps;
  ctx: DispatchContext;
  resumeRemainder?: ActionPath;
}): Promise<{ runId: string; status: string }> {
  const { runId } = ctx.run;
  try {
    const outcome = await withHeartbeat({
      ctx,
      run: async (): Promise<SequenceOutcome> => {
        try {
          return await walkSequence(
            ctx.run.automation.definition.actions,
            ["actions"],
            ctx,
            { resumeRemainder },
          );
        } catch (error) {
          if (error instanceof RunHaltedError) throw error;
          const reason = extractErrorMessage(error);
          deps.logger.error(`Run ${runId} failed: ${reason}`);
          return { kind: "stopped", reason, error: true };
        }
      },
    });
    return await finalizeRun({ deps, ctx, outcome });
  } catch (error) {
    // Whatever ended this execution, its secrets do not stay in memory.
    deps.secretRegistry?.drop(runId);
    if (!(error instanceof RunHaltedError)) throw error;
    const run = await deps.runStore.loadRun(runId);
    deps.logger.debug(`Run ${runId} stopped here: it is "${run?.status}"`);
    return { runId, status: run?.status ?? "cancelled" };
  }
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
   * The wait this resume ends. It is marked as over first, and deleted once the
   * run executes again: a resume that fails, or finds the run still executing
   * another branch, leaves the mark for the next one. When it is gone already,
   * another resume was faster.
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
 * Resume a suspended run after its wait is over.
 *
 * Loads the persisted scope snapshot, rebuilds the dispatch context,
 * and walks the action tree with a `resumeRemainder` pointing at the
 * suspended action — the walker skips ahead, treats the suspended
 * action as already complete, and continues with its successor. A wait of
 * kind `retry` runs the suspended action itself again.
 */
export async function resumeRun(
  deps: DispatchDeps,
  args: ResumeRunArgs,
): Promise<{ status: string }> {
  const { runId } = args;
  const run = await deps.runStore.loadRun(runId);
  if (!run) {
    throw new Error("Cannot resume: this run no longer exists.", { cause: { runId } });
  }

  // A run that ended (canceled, timed out) must never be resurrected by a late
  // wake.
  if (run.status !== "waiting" && run.status !== "running") {
    await dropWaitLocks({ deps, runId });
    deps.logger.debug(
      `resumeRun: run ${runId} is "${run.status}"; skipped resume`,
    );
    return { status: run.status };
  }

  let lock: LoadedWaitLock | undefined;
  if (args.waitLockId !== undefined) {
    lock = await deps.runStore.markWaitLockWoken({
      id: args.waitLockId,
      wokenAt: args.dueAt ?? new Date(),
      payload: args.payload,
    });
    if (!lock) return { status: run.status };
  }

  const owner = crypto.randomUUID();
  const claimed = await deps.runStateStore.claim({
    runId,
    owner,
    status: "waiting",
    staleBefore: new Date(Date.now() - RUN_STALE_AFTER_MS),
  });
  if (!claimed) {
    // Still executing (a sibling branch, or the step that armed this wait), or
    // resumed by someone else. The mark is seen when that execution suspends.
    deps.logger.debug(
      `resumeRun: run ${runId} is executing; its wait is marked as over`,
    );
    return { status: run.status };
  }

  let opened: Awaited<ReturnType<typeof openExecution>>;
  try {
    if (lock && !(await deps.runStore.loadWaitLock(lock.id))) {
      await deps.runStateStore.release({ runId, owner });
      return { status: run.status };
    }
    const dueAt = lock?.wokenAt ?? args.dueAt;
    if (dueAt && isTooLate({ since: dueAt })) {
      await expireRun({ deps, runId, since: dueAt });
      return { status: "failed" };
    }
    opened = await openExecution({
      deps,
      run,
      automation: args.automation,
      owner,
      runAs: args.runAs,
      resumePayload: lock?.wakePayload ?? args.payload,
      retryPath: lock?.kind === "retry" ? lock.actionPath : undefined,
    });
    if (!opened) return { status: "failed" };
    if (!(await deps.runStore.updateRunStatus(runId, "running"))) {
      // Opening the run read its secrets into memory, and nothing runs here.
      deps.secretRegistry?.drop(runId);
      return { status: "cancelled" };
    }
    // After the status: a crash in between leaves a run with a wait that is
    // marked as over, which the sweeper continues.
    if (lock) await deps.runStore.deleteWaitLock(lock.id);
  } catch (error) {
    deps.secretRegistry?.drop(runId);
    await deps.runStateStore.release({ runId, owner });
    throw error;
  }

  // Drop the "actions" anchor before forwarding into the walker — we always
  // start a resume at the top-level actions list, so the remainder is the rest
  // of the suspended action's path.
  return await executeRun({
    deps,
    ctx: opened,
    resumeRemainder: parseActionPath(args.waitedAtPath).slice(1),
  });
}

/**
 * The context to continue a claimed run in: its stored scopes with the live
 * state read again (it may have changed while the run waited). Ends the run and
 * returns undefined when its service account is gone. Throws when something
 * cannot be read right now.
 */
async function openExecution({
  deps,
  run,
  automation,
  owner,
  runAs: knownRunAs,
  resumePayload,
  retryPath,
}: {
  deps: DispatchDeps;
  run: LoadedRun;
  automation: LoadedAutomation;
  owner: string;
  runAs?: RunAsAccount;
  resumePayload?: Record<string, unknown>;
  retryPath?: string;
}): Promise<DispatchContext | undefined> {
  const runId = run.id;
  const runAs =
    knownRunAs ?? (await resolveRunAsAccount({ deps, runAs: automation.runAs }));
  if (runAs.state === "deleted") {
    // It must not go on as nobody.
    await endRun({ deps, runId, status: "failed", errorMessage: RUN_AS_DELETED_ERROR });
    return undefined;
  }
  const persisted = await deps.runStateStore.load(runId);
  const scope = persisted
    ? { ...persisted.scopeSnapshot }
    : scopeOfRun({ run });
  if (resumePayload !== undefined) scope.resume = { payload: resumePayload };
  await enrichScopeWithState({
    scope,
    client: deps.healthStateProvider,
    logger: deps.logger,
    contextKey: run.contextKey,
    usesState: automation.definition.uses_state,
    transitionWindowMinutes: automation.definition.state_window_minutes,
    runAsAccess: runAs.access,
  });
  await enrichRunScopeWithOutcomes({ scope, deps, automation });

  const wrappedDeps = withRunSecretCapture(deps, runId);
  // Cross-pod mask re-seed: this pod may not be the one that resolved the
  // run's secrets, so re-populate its (empty) mask set from the declared
  // refs BEFORE walking / persisting — otherwise carried scope / artifact
  // values would persist unmasked here. See `reseed-run-secrets.ts`.
  await reseedRunMaskSet(deps, wrappedDeps, runId, automation);
  return {
    deps: wrappedDeps,
    run: {
      runId,
      automation,
      triggerId: run.triggerId,
      triggerEventId: run.triggerEventId,
      contextKey: run.contextKey,
      startedAt: run.startedAt,
    },
    execution: {
      ...newExecution({
        rootScope: scope,
        iterationScopes: persisted?.iterationScopes,
        retryPath,
      }),
      owner,
    },
    payload: run.triggerPayload,
    scope,
    resuming: true,
    runAsAccess: runAs.access,
  };
}

/** The scope a run started with, for a run without stored state. */
function scopeOfRun({ run }: { run: LoadedRun }): Record<string, unknown> {
  return buildInitialScope({
    triggerId: run.triggerId,
    triggerEventId: run.triggerEventId,
    payload: run.triggerPayload,
    startedAt: run.startedAt,
    subject: run.subject ?? undefined,
  });
}

/**
 * Continue a run whose execution died (see `RunStateStore.findStalledRunIds`),
 * from its last completed action. Takes the run over first; does nothing when
 * its owner turns out to be alive.
 */
export async function recoverStalledRun(
  deps: DispatchDeps,
  args: {
    runId: string;
    automation: LoadedAutomation;
    /** Heartbeat age (ms) above which the owner is dead. */
    staleAfterMs?: number;
  },
): Promise<{ status: string }> {
  const { runId } = args;
  const run = await deps.runStore.loadRun(runId);
  if (!run) {
    throw new Error("Cannot recover: this run no longer exists.", { cause: { runId } });
  }
  if (run.status !== "running" && run.status !== "waiting") {
    return { status: run.status };
  }
  const waits = await deps.runStore.findWaitLocksByRun(runId);
  // Suspended on purpose: whatever ends the wait continues the run.
  if (run.status === "waiting" && waits.length > 0) return { status: run.status };

  const persisted = await deps.runStateStore.load(runId);
  if (!persisted) {
    // No snapshot — give up on this run rather than re-running from
    // scratch (it may have already had observable side effects).
    await endRun({
      deps,
      runId,
      status: "failed",
      errorMessage: "Stalled run had no persisted state; cannot safely recover",
    });
    return { status: "failed" };
  }
  const owner = crypto.randomUUID();
  const claimed = await deps.runStateStore.claim({
    runId,
    owner,
    status: run.status,
    staleBefore: new Date(Date.now() - (args.staleAfterMs ?? RUN_STALE_AFTER_MS)),
  });
  if (!claimed) return { status: run.status };

  const { lastActionPath } = persisted;
  const inParallel = [lastActionPath, ...waits.map((wait) => wait.actionPath)].find(
    (path) => path && parseActionPath(path).includes("parallel"),
  );
  if (inParallel) {
    // Stalled inside a parallel branch means we lost branch concurrency
    // state — we don't know which sibling branches completed (side effects
    // done) versus were still running on the dead host. Rerunning the whole
    // parallel would double-fire completed branches; recovering one branch in
    // isolation would skip incomplete ones. Fail loudly so an operator
    // notices. (Intentional waits inside parallel branches ride the wait-lock
    // resume path, not this one.)
    await endRun({
      deps,
      runId,
      status: "failed",
      errorMessage: `Stalled inside parallel branch at ${inParallel} — branch concurrency state lost; manual recovery required`,
    });
    return { status: "failed" };
  }
  if (waits.length > 0) {
    // Died between arming a wait and suspending, or between a wake and going
    // on. The wait says where the run is; going back to an earlier step would
    // repeat its effects.
    return await suspend({ deps, runId, owner, automation: args.automation });
  }
  if (isTooLate({ since: persisted.lastHeartbeatAt })) {
    await expireRun({ deps, runId, since: persisted.lastHeartbeatAt });
    return { status: "failed" };
  }
  const ctx = await openExecution({ deps, run, automation: args.automation, owner });
  if (!ctx) return { status: "failed" };
  try {
    if (!(await deps.runStore.updateRunStatus(runId, "running"))) {
      deps.secretRegistry?.drop(runId);
      return { status: "cancelled" };
    }
  } catch (error) {
    deps.secretRegistry?.drop(runId);
    throw error;
  }
  // Without a completed step, start from the top. A stall in the middle of a
  // `repeat` iteration is safe: iterations are sequential and the path tells
  // exactly which iteration's body to continue.
  return await executeRun({
    deps,
    ctx,
    resumeRemainder:
      lastActionPath === null ? undefined : parseActionPath(lastActionPath).slice(1),
  });
}

/**
 * Leave the run to its waits. A wait that was over before the run got here is
 * continued right away: its wake could not claim the run then.
 */
async function suspend({
  deps,
  runId,
  owner,
  automation,
}: {
  deps: DispatchDeps;
  runId: string;
  owner: string;
  automation: LoadedAutomation;
}): Promise<{ status: string }> {
  if (!(await deps.runStore.updateRunStatus(runId, "waiting"))) {
    throw new RunHaltedError({ runId });
  }
  await deps.runStateStore.release({ runId, owner });
  try {
    const locks = await deps.runStore.findWaitLocksByRun(runId);
    const [woken] = locks
      .filter((lock) => lock.wokenAt !== null)
      .toSorted((a, b) => Number(a.wokenAt) - Number(b.wokenAt));
    if (woken) {
      return await resumeRun(deps, {
        runId,
        automation,
        waitLockId: woken.id,
        waitedAtPath: woken.actionPath,
      });
    }
  } catch (error) {
    // The mark stays; the sweeper continues the run.
    deps.logger.warn(
      `Run ${runId}: could not continue after its wait yet: ${extractErrorMessage(error)}`,
    );
  }
  return { status: "waiting" };
}

/**
 * End a run whose wait ran out of time. Nothing happens while the run executes
 * another branch, or when the wait turns out to be over; the caller's timer or
 * the sweeper comes back.
 */
export async function failTimedOutWait({
  deps,
  lock,
  errorMessage,
}: {
  deps: DispatchDeps;
  lock: LoadedWaitLock;
  errorMessage: string;
}): Promise<boolean> {
  const { runId } = lock;
  const owner = crypto.randomUUID();
  const claimed = await deps.runStateStore.claim({
    runId,
    owner,
    status: "waiting",
    staleBefore: new Date(Date.now() - RUN_STALE_AFTER_MS),
  });
  if (!claimed) return false;
  const current = await deps.runStore.loadWaitLock(lock.id);
  if (!current || current.wokenAt !== null) {
    await deps.runStateStore.release({ runId, owner });
    return false;
  }
  await endRun({ deps, runId, status: "failed", errorMessage });
  return true;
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
 * Read-only until it acts; `resumeRun` claims the run, so a concurrent
 * re-check / sweep can't double-resume. A run that still executes (a sibling
 * branch) is checked too: its wait is then marked as over.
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
  if (run.status !== "waiting" && run.status !== "running") {
    // Cancelled / terminal — drop the stale lock.
    await deps.runStore.deleteWaitLock(args.waitLockId);
    return "gone";
  }

  const runAs = await resolveRunAsAccount({
    deps,
    runAs: args.automation.runAs,
  });
  if (runAs.state === "deleted") {
    await endRun({
      deps,
      runId: args.runId,
      status: "failed",
      errorMessage: RUN_AS_DELETED_ERROR,
    });
    return "failed";
  }

  // Rebuild the scope from the snapshot + re-enrich live state so the
  // condition sees CURRENT state, not the value at suspension time.
  const persisted = await deps.runStateStore.load(args.runId);
  const scope = persisted
    ? storedScopeAt({ state: persisted, actionPath: lock.actionPath })
    : scopeOfRun({ run });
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
    const failed = await failTimedOutWait({
      deps,
      lock,
      errorMessage: `wait_until timed out after waiting for its condition`,
    });
    if (failed) return "failed";
  }

  return "still-waiting";
}

// ─── Run finalization ─────────────────────────────────────────────────────

async function finalizeRun({
  deps,
  ctx,
  outcome,
}: {
  deps: DispatchDeps;
  ctx: DispatchContext;
  outcome: SequenceOutcome;
}): Promise<{ runId: string; status: string }> {
  const { runId } = ctx.run;
  if (outcome.kind === "suspended") {
    // Without a path: the suspending action already checkpointed its real one,
    // and a crash recovery needs that to go on after the wait.
    await checkpoint(ctx);
    // A resume fills the mask set again, possibly on another pod.
    deps.secretRegistry?.drop(runId);
    const { status } = await suspend({
      deps,
      runId,
      owner: ctx.execution.owner,
      automation: ctx.run.automation,
    });
    return { runId, status };
  }
  await assertOwned(ctx);
  const failed = outcome.kind === "stopped" && outcome.error === true;
  const status = failed ? "failed" : "success";
  await endRun({
    deps,
    runId,
    status,
    errorMessage: outcome.kind === "stopped" ? outcome.reason : undefined,
  });
  return { runId, status };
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
        if (
          remainder.length === 1 &&
          ctx.execution.retryPath !== formatActionPath(path)
        ) {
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
        const outcome = await runStep(action, path, ctx, {
          resumeRemainder: remainder.slice(1),
        });
        const propagated = propagate(outcome, action.continue_on_error, ctx, path);
        if (propagated.terminal) return propagated.terminal;
        continue;
      }

      // After the resume target we walk normally — no more remainder.
      const outcome = await runStep(action, path, ctx);
      const propagated = propagate(outcome, action.continue_on_error, ctx, path);
      if (propagated.terminal) return propagated.terminal;
    }
    return { kind: "completed" };
  }

  for (const [i, action] of actions.entries()) {
    const path: ActionPath = [...basePath, i];
    const outcome = await runStep(action, path, ctx);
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

/**
 * Execute one action, if this execution still owns the run. An error it throws
 * (a template that cannot be evaluated, a path that does not exist anymore) is
 * a failure of the step, subject to its `continue_on_error`.
 */
async function runStep(
  action: Action,
  path: ActionPath,
  ctx: DispatchContext,
  options: ExecuteOptions = {},
): Promise<StepOutcome> {
  await assertOwned(ctx);
  try {
    return await executeAction(action, path, ctx, options);
  } catch (error) {
    if (error instanceof RunHaltedError) throw error;
    const message = extractErrorMessage(error);
    const { runStore } = ctx.deps;
    const { runId } = ctx.run;
    const actionPath = formatActionPath(path);
    // A wait the step armed before it failed must not continue the run later.
    for (const lock of await runStore.findWaitLocksByRun(runId)) {
      if (lock.actionPath === actionPath) await runStore.deleteWaitLock(lock.id);
    }
    const step = await runStore.findStepByPath(runId, actionPath);
    if (step && (step.status === "running" || step.status === "waiting")) {
      await runStore.updateStep(step.id, { status: "failed", errorMessage: message });
    }
    return { kind: "failed", error: message };
  }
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

// ─── Retry of a failed step ───────────────────────────────────────────────

/** How often a step runs again after it failed for now. */
const MAX_STEP_RETRIES = 3;
/** The longest a step waits for its next attempt; longer means it failed. */
const MAX_RETRY_DELAY_MS = 60 * 60_000;
/** Head start of the queue job over the sweeper, its backstop. */
const RETRY_SWEEP_GRACE_MS = 60_000;

/** The step row to work on: a new one, or the failed one that runs again. */
async function openStep(
  ctx: DispatchContext,
  input: {
    path: ActionPath;
    actionId: string | null;
    actionKind: ActionKind;
    providerActionId: string | null;
  },
): Promise<{ stepId: string; attempt: number }> {
  const { runStore } = ctx.deps;
  const { runId } = ctx.run;
  const { path, ...step } = input;
  const actionPath = formatActionPath(path);
  if (ctx.execution.retryPath === actionPath) {
    const failed = await runStore.findStepByPath(runId, actionPath);
    if (failed) {
      await runStore.updateStep(failed.id, {
        status: "running",
        incrementAttempts: true,
      });
      return { stepId: failed.id, attempt: failed.attempts + 1 };
    }
  }
  const stepId = await runStore.createStep({ runId, actionPath, ...step });
  return { stepId, attempt: 1 };
}

/**
 * Suspend the run and execute the step at `path` again after `delayMs`.
 * Undefined when it was tried often enough, or would have to wait too long.
 */
async function retryStepLater({
  ctx,
  path,
  stepId,
  attempt,
  delayMs,
  error,
}: {
  ctx: DispatchContext;
  path: ActionPath;
  stepId: string;
  attempt: number;
  delayMs: number;
  error: string;
}): Promise<StepOutcome | undefined> {
  if (attempt > MAX_STEP_RETRIES) return undefined;
  if (!Number.isFinite(delayMs) || delayMs > MAX_RETRY_DELAY_MS) return undefined;
  const { runId } = ctx.run;
  const seconds = Math.max(Math.ceil(delayMs / 1000), 1);
  const retryAt = new Date(Date.now() + seconds * 1000);
  const actionPath = formatActionPath(path);
  const waitLockId = await ctx.deps.runStore.createWaitLock({
    runId,
    actionPath,
    kind: "retry",
    eventId: `@@retry:${runId}:${actionPath}`,
    contextKey: null,
    filterTemplate: null,
    timeoutAt: new Date(retryAt.getTime() + RETRY_SWEEP_GRACE_MS),
  });
  await ctx.deps.runStore.updateStep(stepId, {
    status: "waiting",
    errorMessage: error,
    resultPayload: { attempt, retryAt: retryAt.toISOString() },
  });
  await wakeLater({
    ctx,
    queueName: STEP_RETRY_QUEUE_NAME,
    waitLockId,
    seconds,
    jobId: `${runId}:${waitLockId}`,
  });
  return { kind: "suspended", stepId };
}

/**
 * Enqueue the job that ends a wait. The wait lock is stored already and the
 * sweeper ends it too, so a queue that is down only costs time.
 */
async function wakeLater({
  ctx,
  queueName,
  waitLockId,
  seconds,
  jobId,
}: {
  ctx: DispatchContext;
  queueName: string;
  waitLockId: string;
  seconds: number;
  jobId: string;
}): Promise<void> {
  const { runId } = ctx.run;
  try {
    await ctx.deps.queueManager.getQueue<DelayResumeJob>(queueName).enqueue({
      data: { runId, waitLockId },
      options: { startDelay: seconds, jobId },
    });
  } catch (error) {
    ctx.deps.logger.warn(
      `Run ${runId}: could not schedule the end of a wait, the periodic check ends it: ${extractErrorMessage(error)}`,
    );
  }
}

// ─── Primitive: `action` (provider call) ─────────────────────────────────

async function executeProviderAction(
  action: ProviderAction,
  path: ActionPath,
  ctx: DispatchContext,
): Promise<StepOutcome> {
  const registry = ctx.deps.registries.actions;
  const registered = registry.getAction(action.action);

  const { stepId, attempt } = await openStep(ctx, {
    path,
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
      scope: actionRunScope(ctx.scope),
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
    const mayRetry =
      typeof result.error !== "object" || result.error.retryable !== false;
    if (result.retryAfterMs !== undefined && mayRetry) {
      const retry = await retryStepLater({
        ctx,
        path,
        stepId,
        attempt,
        delayMs: result.retryAfterMs,
        error: message,
      });
      if (retry) return retry;
    }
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

  // Resume path inside a choose looks like ["choose", branchIdx, "sequence", ...]
  // or, in the else branch, ["else", ...].
  if (resumeRemainder !== undefined && resumeRemainder.length > 0) {
    const [branchKind, branchIdx, sequenceKey] = resumeRemainder;
    const taken =
      branchKind === "else"
        ? {
            sequence: action.else,
            basePath: [...path, "else"],
            inner: resumeRemainder.slice(1),
            resumedBranch: "else" as const,
          }
        : branchKind === "choose" &&
            typeof branchIdx === "number" &&
            sequenceKey === "sequence"
          ? {
              sequence: action.choose[branchIdx]?.sequence,
              basePath: [...path, "choose", branchIdx, "sequence"],
              inner: resumeRemainder.slice(3),
              resumedBranch: branchIdx,
            }
          : undefined;
    if (!taken) {
      throw new Error(
        `Resume path corrupt at ${formatActionPath(path)}: expected a branch of "choose", got ${JSON.stringify(
          resumeRemainder,
        )}`,
      );
    }
    if (!taken.sequence) {
      const message = `Resume target ${
        taken.resumedBranch === "else" ? "else" : `choose[${taken.resumedBranch}]`
      } no longer exists in this automation definition`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    const outcome = await walkSequence(taken.sequence, taken.basePath, ctx, {
      resumeRemainder: taken.inner,
    });
    await ctx.deps.runStore.updateStep(stepId, {
      status: groupStatus(outcome),
      resultPayload: { resumedBranch: taken.resumedBranch },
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

  // Walk every branch concurrently, until each
  // branch has reached a terminal outcome (completed / failed / stopped
  // / suspended). A branch reaching "suspended" means its inner
  // wait_for_trigger or delay wrote a wait-lock — the parallel keeps
  // the rest of the branch outcomes around and itself suspends.
  const promises = action.parallel.map(async (a, i) =>
    walkSequence([a], [...path, "parallel", i], ctx),
  );
  // Every branch comes to its end first, also when one throws: none may go on
  // behind a run that ended.
  const settled = await Promise.allSettled(promises);
  const outcomes = settled.map((branch): SequenceOutcome => {
    if (branch.status === "rejected") throw branch.reason;
    return branch.value;
  });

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
 * suspended; any failure (without `continue_on_error`) fails it; a branch
 * that stopped the run (a `stop`, or a `condition` that did not hold) stops
 * it here, after the other branches came to their end; else it completes.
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
  const stopped = action.parallel
    .map((_, i) => branchOutcomes[String(i)])
    .find((o) => o?.status === "stopped");
  if (stopped) {
    return { kind: "stopped", reason: stopped.reason ?? "", error: false };
  }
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
    const rendered = renderSeconds({
      template: action.delay.template,
      context: templateContext(ctx),
      filters: ctx.deps.filters,
    });
    if (rendered === undefined) {
      const message = `delay template evaluated to an invalid duration (a number of seconds is needed): ${action.delay.template}`;
      await ctx.deps.runStore.updateStep(stepId, {
        status: "failed",
        errorMessage: message,
      });
      return { kind: "failed", error: message };
    }
    seconds = rendered;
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

  await wakeLater({
    ctx,
    queueName: DELAY_QUEUE_NAME,
    waitLockId,
    seconds,
    jobId: `${ctx.run.runId}:${waitLockId}`,
  });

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

  return await runRepeatLoop({ action, path, ctx, stepId, forEachList });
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

  return await runRepeatLoop({
    action,
    path,
    ctx,
    stepId,
    forEachList,
    resume: { iteration: iterIdx, remainder: inner },
  });
}

/** What `repeat` reads of the run's scope anew when an iteration continues. */
const LIVE_SCOPE_KEYS = ["health", "state", "resume"];

/**
 * The scope an iteration was suspended with, with the live state (and the event
 * that ended the wait) of the run's scope. Undefined when none was stored.
 */
async function continuedIterationScope({
  ctx,
  key,
}: {
  ctx: DispatchContext;
  key: string;
}): Promise<Record<string, unknown> | undefined> {
  const stored = ctx.execution.iterationScopes[key];
  if (!stored) return undefined;
  const scope = { ...stored };
  for (const live of LIVE_SCOPE_KEYS) {
    if (live in ctx.scope) scope[live] = ctx.scope[live];
  }
  // The iteration may have made the run about other systems.
  await enrichRunScopeWithOutcomes({
    scope,
    deps: ctx.deps,
    automation: ctx.run.automation,
  });
  return scope;
}

/**
 * Drive the iterations: from the first one, or from the one `resume` names,
 * which continues after the wait it was suspended on and counts like any other.
 */
async function runRepeatLoop({
  action,
  path,
  ctx,
  stepId,
  forEachList,
  resume,
}: {
  action: RepeatInput;
  path: ActionPath;
  ctx: DispatchContext;
  stepId: string;
  forEachList: unknown[] | undefined;
  resume?: { iteration: number; remainder: ActionPath };
}): Promise<StepOutcome> {
  const { repeat } = action;
  const { iterationScopes } = ctx.execution;
  if ("for_each" in repeat && !forEachList) {
    // Should never happen — fresh execution and resume both set this
    // — but guard so we fail loud instead of silently iterating zero.
    const message = `repeat at ${formatActionPath(path)} resumed without a cached for_each list`;
    await ctx.deps.runStore.updateStep(stepId, {
      status: "failed",
      errorMessage: message,
    });
    return { kind: "failed", error: message };
  }
  const limit =
    "count" in repeat
      ? repeat.count
      : "for_each" in repeat
        ? (forEachList?.length ?? 0)
        : (repeat.max_iterations ?? DEFAULT_MAX_ITERATIONS);
  const holds = (condition: Condition, child: DispatchContext): boolean => {
    try {
      return evaluateCondition(condition, templateContext(child), ctx.deps.filters);
    } catch {
      return false;
    }
  };

  let iterationsRun = resume?.iteration ?? 0;
  let outcome: SequenceOutcome = { kind: "completed" };
  for (let i = iterationsRun; i < limit; i += 1) {
    const continued = i === resume?.iteration ? resume : undefined;
    const sequencePath: ActionPath = [...path, "repeat", i, "sequence"];
    const key = iterationKey(sequencePath);
    const scope =
      (continued && (await continuedIterationScope({ ctx, key }))) ??
      withRepeatContext(ctx.scope, {
        index: i,
        ...(forEachList === undefined ? {} : { item: forEachList[i] }),
      });
    const child: DispatchContext = { ...ctx, scope };
    if ("while" in repeat && !continued && !holds(repeat.while, child)) break;
    iterationScopes[key] = scope;
    outcome = await walkSequence(repeat.sequence, sequencePath, child, {
      resumeRemainder: continued?.remainder,
    });
    iterationsRun = i + 1;
    // A suspended iteration needs its scope to go on.
    if (outcome.kind === "suspended") break;
    delete iterationScopes[key];
    if (outcome.kind !== "completed") break;
    if ("until" in repeat && holds(repeat.until, child)) break;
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

  // In place: the checkpoint reads this very object.
  Object.assign(ctx.scope, extendVariables(ctx.scope, rendered));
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
  // `continue_on_error` turns the guard into a note: the run goes on.
  if (action.continue_on_error) {
    await checkpoint(ctx, path);
    return { kind: "ok" };
  }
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
  const { stepId, attempt } = await openStep(ctx, {
    path,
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
  let source: FindArtifactSourceResolution;
  try {
    source = await resolveFindArtifactSource({
      from: config.from ?? "this_automation",
      ownAutomationId: ctx.run.automation.id,
      // Fails closed: no run-as account or no resolver reads no other automation.
      readScope: async () =>
        runAs && ctx.deps.artifactReadScopeFor
          ? ctx.deps.artifactReadScopeFor(runAs)
          : { kind: "ids", ids: [] },
    });
  } catch (error) {
    // Not "nothing found": later steps would act on an answer nobody gave.
    const message = `Could not check which automations the service account may read: ${extractErrorMessage(error)}`;
    const retry = await retryStepLater({
      ctx,
      path,
      stepId,
      attempt,
      delayMs: LOOKUP_RETRY_DELAY_MS,
      error: message,
    });
    return retry ?? fail(message);
  }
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

/** Wait before a step whose access lookup failed runs again. */
const LOOKUP_RETRY_DELAY_MS = 30_000;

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
  // continue the current walk inline. Idempotent: the lock delete + this execution's claim on the run serialize this with a racing Stage-2 wake (it
  // can only mark the lock as over, and finds it gone).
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
    await wakeLater({
      ctx,
      queueName: WAIT_TIMEOUT_QUEUE_NAME,
      waitLockId,
      seconds: Math.max(Math.ceil((timeoutAt.getTime() - Date.now()) / 1000), 0),
      jobId: `${ctx.run.runId}:${waitLockId}:timeout`,
    });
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
