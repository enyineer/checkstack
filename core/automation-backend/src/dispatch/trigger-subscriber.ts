import { deriveTriggerId as triggerIdOfEvent } from "@checkstack/automation-common";
import type { AfterPluginsReadyContext } from "@checkstack/backend-api";
/**
 * Trigger fan-in for the automation dispatch engine.
 *
 * Subscribes to every registered hook-backed trigger in `afterPluginsReady`,
 * routes each emission to the matching enabled automations, and respects
 * each automation's concurrency mode (single / parallel / queued / restart).
 *
 * Also handles `wait_for_trigger` resumption: every incoming event is
 * cross-referenced against `automation_wait_locks` and matching waits
 * are woken up.
 */
import type {
  EntityChanged,
  Trigger,
} from "@checkstack/automation-common";
import { coreHooks, type WorkOutcome } from "@checkstack/backend-api";
import { automationResourceTypes } from "@checkstack/automation-common";
import {
  SYSTEM_ACTOR,
  extractErrorMessage,
  type Actor,
  type Logger,
} from "@checkstack/common";

import type { AutomationStore } from "../automation-store";
import type {
  RegisteredTrigger,
  RunAsAccess,
  TriggerTeardown,
} from "@checkstack/automation-backend-api";
import { evaluate, parseCondition } from "@checkstack/template-engine";

import { prepareRun, resumeRun, type PreparedRun } from "./engine";
import {
  concurrencyLockKey,
  concurrencyScopeKey,
  fullQueue,
  type FullQueue,
} from "./run-queue";
import { forEachSettled } from "./for-each-settled";
import { loadAutomation } from "./load-automation";
import { resolveRunSubject } from "./run-subject";
import {
  entityOfChange,
  entityOfPayload,
  eventReadProblems,
  isPayloadRecord,
  visiblePayloadOf,
  resolveRunAsAccount,
  type RunAsAccount,
  RUN_AS_DELETED_ERROR,
} from "./run-as";
import { evaluateCondition } from "./condition";
import { renderString } from "./render";
import { buildInitialScope, seedContextArtifacts } from "./scope";
import { enrichRunScopeWithOutcomes, enrichScopeWithState } from "./state-scope";
import { outcomeConditionsIn } from "../outcomes/outcome-conditions";
import { isTooLate } from "./staleness";
import { armDwell, stateHolds, type StartRunFromDwell } from "./dwell";
import {
  evaluateOutcomeGate,
  OUTCOME_ARMED_STATUS,
  type OutcomeSource,
} from "./outcome-gate";
import type { EntityReadArgs } from "../entity/registry";
import {
  DwellGoneError,
  type DispatchDeps,
  type LoadedAutomation,
  type LoadedWaitLock,
} from "./types";

/**
 * Subscription handle returned by `setupTriggerSubscriptions`. Calling
 * `dispose()` unsubscribes every hook and tears down every setup-backed
 * trigger of this process. Used at shutdown.
 */
export interface TriggerSubscriptions {
  dispose: () => Promise<void>;
}

/**
 * Type of `onHook` injected by the plugin runtime in afterPluginsReady.
 * Mirrors the shape from `@checkstack/backend-api` — note that the
 * call returns a sync `HookUnsubscribe` (an async function), not a
 * Promise<HookUnsubscribe>.
 */
export type OnHookFn = AfterPluginsReadyContext["onHook"];

export interface SetupTriggerSubscriptionsArgs {
  deps: DispatchDeps;
  onHook: OnHookFn;
  automationStore: AutomationStore;
  logger: Logger;
}

/**
 * Parse a setup-backed trigger's stored per-automation config with the
 * trigger's versioned config schema (migrate, then validate leniently, like
 * every other stored-config read). A trigger without `config` gets
 * `undefined`.
 */
export async function parseTriggerSetupConfig({
  trigger,
  rawConfig,
}: {
  trigger: Pick<RegisteredTrigger, "config">;
  rawConfig: unknown;
}): Promise<{ ok: true; config: unknown } | { ok: false; reason: string }> {
  if (!trigger.config) return { ok: true, config: undefined };
  try {
    const config = await trigger.config.parseStoredAssumingV1({
      rawData: rawConfig ?? {},
    });
    return { ok: true, config };
  } catch (error) {
    return {
      ok: false,
      reason: `its config is invalid (${extractErrorMessage(error)})`,
    };
  }
}

export async function setupTriggerSubscriptions(
  args: SetupTriggerSubscriptionsArgs,
): Promise<TriggerSubscriptions> {
  const teardowns: Array<() => Promise<void>> = [];

  const triggers = args.deps.registries.triggers.getTriggers();
  args.logger.debug(
    `⚙️  Setting up ${triggers.length} automation trigger subscriptions`,
  );

  for (const trigger of triggers) {
    if (trigger.hook) {
      const teardown = args.onHook({
        hook: trigger.hook,
        listener: async (payload, meta) => {
          if (!isPayloadRecord(payload)) {
            args.logger.warn(
              `Trigger ${trigger.qualifiedId} received a non-object payload; skipping firing.`,
            );
            return;
          }
          return await handleTriggerFiring({
            deps: args.deps,
            automationStore: args.automationStore,
            qualifiedEventId: trigger.qualifiedId,
            triggerPayload: payload,
            actor: meta?.actor ?? SYSTEM_ACTOR,
            contextKey: (await trigger.contextKey?.({ payload })) ?? null,
            deliveryId: meta?.eventId,
            occurredAt: meta?.occurredAt ? new Date(meta.occurredAt) : undefined,
          });
        },
        options: {
          mode: "work-queue",
          workerGroup: `automation-trigger-${trigger.qualifiedId}`,
          // A late event starts nothing, but ends the runs that waited for it.
          staleAfterSeconds: "never",
        },
      });
      teardowns.push(teardown);
      continue;
    }
  }

  // Setup-backed triggers: one setup per (automation, trigger) of the enabled
  // automations, on every instance, following changes to them.
  const setups = createTriggerSetups(args);
  for (const hook of [
    coreHooks.resourceCreated,
    coreHooks.resourceUpdated,
    coreHooks.resourceDeleted,
  ]) {
    teardowns.push(
      args.onHook({
        hook,
        listener: async ({ resourceType, ids }) => {
          if (resourceType !== automationResourceTypes.automation) return;
          for (const automationId of ids) await setups.sync({ automationId });
        },
        options: { mode: "broadcast" },
      }),
    );
  }
  teardowns.push(() => setups.dispose());
  await setups.syncAll();

  return {
    dispose: async () => {
      for (const teardown of teardowns.toReversed()) {
        try {
          await teardown();
        } catch (error) {
          args.logger.warn(
            `Failed to tear down trigger subscription: ${extractErrorMessage(error)}`,
          );
        }
      }
    },
  };
}

/**
 * The setup-backed triggers this process runs, per automation. `sync` brings one
 * automation to its stored state: it tears down what is gone or changed and sets
 * up what is new.
 */
function createTriggerSetups({
  deps,
  automationStore,
  logger,
}: Pick<
  SetupTriggerSubscriptionsArgs,
  "deps" | "automationStore" | "logger"
>): {
  syncAll: () => Promise<void>;
  sync: (args: { automationId: string }) => Promise<void>;
  dispose: () => Promise<void>;
} {
  const live = new Map<
    string,
    Map<string, { config: string; teardown: TriggerTeardown }>
  >();
  let queue: Promise<void> = Promise.resolve();
  let disposed = false;

  const tearDown = async ({
    teardown,
    reason,
  }: {
    teardown: TriggerTeardown;
    reason: "removed" | "shutdown";
  }) => {
    try {
      await teardown({ reason });
    } catch (error) {
      logger.warn(
        `Failed to tear down trigger: ${extractErrorMessage(error)}`,
      );
    }
  };

  const apply = async ({
    automationId,
    automation,
  }: {
    automationId: string;
    automation: Pick<LoadedAutomation, "definition"> | undefined;
  }) => {
    if (disposed) return;
    const setups = live.get(automationId) ?? new Map();
    const wanted = new Map<
      string,
      { trigger: RegisteredTrigger; triggerId: string; rawConfig: unknown }
    >();
    for (const declared of automation?.definition.triggers ?? []) {
      const trigger = deps.registries.triggers.getTrigger(declared.event);
      if (!trigger?.setup) continue;
      const triggerId = declared.id ?? deriveTriggerId(declared);
      wanted.set(`${declared.event}\u0000${triggerId}`, {
        trigger,
        triggerId,
        rawConfig: declared.config,
      });
    }

    for (const [key, setup] of setups) {
      const next = wanted.get(key);
      if (next && JSON.stringify(next.rawConfig ?? null) === setup.config) {
        wanted.delete(key);
        continue;
      }
      setups.delete(key);
      await tearDown({ teardown: setup.teardown, reason: "removed" });
    }
    for (const [key, { trigger, triggerId, rawConfig }] of wanted) {
      // The stored config is raw JSON from the automation definition: migrate
      // and validate it with the trigger's own versioned schema before `setup`
      // sees it. A trigger that cannot be set up (an invalid config, a cron
      // pattern that does not parse) is logged and skipped: it must not keep
      // the others, or the platform, from starting.
      try {
        const parsed = await parseTriggerSetupConfig({ trigger, rawConfig });
        if (!parsed.ok) throw new Error(parsed.reason);
        const teardown = await trigger.setup?.({
          config: parsed.config,
          identity: { automationId, triggerId },
          fire: async (payload) => {
            if (!isPayloadRecord(payload)) {
              logger.warn(
                `Trigger ${trigger.qualifiedId} fired a non-object payload; skipping firing.`,
              );
              return;
            }
            await fireForAutomation({
              deps,
              automationStore,
              automationId,
              triggerId,
              qualifiedEventId: trigger.qualifiedId,
              triggerPayload: payload,
            });
          },
          logger,
        });
        if (teardown) {
          setups.set(key, { config: JSON.stringify(rawConfig ?? null), teardown });
        }
      } catch (error) {
        logger.warn(
          `Trigger ${trigger.qualifiedId} not set up for automation ${automationId}: ${extractErrorMessage(error)}`,
        );
      }
    }
    if (setups.size > 0) live.set(automationId, setups);
    else live.delete(automationId);
  };

  /** One at a time: two changes of one automation must not interleave. */
  const inOrder = (run: () => Promise<void>): Promise<void> => {
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  };

  return {
    syncAll: () =>
      inOrder(async () => {
        for (const automation of await automationStore.listEnabled()) {
          await apply({ automationId: automation.id, automation });
        }
      }),
    sync: ({ automationId }) =>
      inOrder(async () => {
        const automation = await automationStore.getById(automationId);
        await apply({
          automationId,
          automation: automation?.status === "enabled" ? automation : undefined,
        });
      }),
    dispose: () =>
      inOrder(async () => {
        disposed = true;
        for (const setups of live.values()) {
          for (const { teardown } of setups.values()) {
            await tearDown({ teardown, reason: "shutdown" });
          }
        }
        live.clear();
      }),
  };
}

/**
 * Fire a trigger that belongs to ONE automation (a schedule, a setup-backed
 * trigger): waits on the event resume as usual, but only this automation starts
 * a run. Reads the automation from the store, so a fire that comes after it was
 * disabled or changed does nothing; `false` says so.
 */
export async function fireForAutomation({
  automationId,
  triggerId,
  ...args
}: Omit<HandleTriggerFiringArgs, "actor" | "contextKey"> & {
  automationId: string;
  triggerId: string;
}): Promise<boolean> {
  const automation = await loadAutomation({
    automationStore: args.automationStore,
    automationId,
  });
  const trigger = automation?.definition.triggers.find(
    (declared) =>
      declared.event === args.qualifiedEventId &&
      (declared.id ?? deriveTriggerId(declared)) === triggerId,
  );
  if (!automation || automation.status !== "enabled" || !trigger) return false;
  const registered = args.deps.registries.triggers.getTrigger(
    args.qualifiedEventId,
  );
  const contextKey =
    (await registered?.contextKey?.({ payload: args.triggerPayload })) ?? null;
  // Fires on a schedule with no acting caller: the system is the actor.
  const steps = [
    () => wakeWaitingRuns({ ...args, actor: SYSTEM_ACTOR, contextKey }),
    () =>
      maybeStartRun({
        deps: args.deps,
        automation,
        trigger,
        triggerPayload: args.triggerPayload,
        actor: SYSTEM_ACTOR,
        contextKey,
        eventId: args.qualifiedEventId,
        deliveryId: args.deliveryId,
      }),
  ];
  await forEachSettled({ items: steps, run: (step) => step() });
  return true;
}

/**
 * Apply the trigger's optional `projectPayload` for THIS automation's config.
 * Returns undefined (skip the firing) when the projection throws - a broken
 * projection must not start a run on a half-built payload.
 */
async function projectTriggerPayload({
  input,
  registered,
}: {
  input: MaybeStartRunArgs;
  registered: ReturnType<DispatchDeps["registries"]["triggers"]["getTrigger"]>;
}): Promise<MaybeStartRunArgs | undefined> {
  if (!registered?.projectPayload) return input;
  try {
    const projected = await registered.projectPayload({
      payload: input.triggerPayload,
      config: input.trigger.config,
    });
    return { ...input, triggerPayload: projected as Record<string, unknown> };
  } catch (error) {
    input.deps.logger.warn(
      `Trigger payload projection threw; skipping firing: ${extractErrorMessage(error)}`,
    );
    return;
  }
}

export interface HandleTriggerFiringArgs {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  qualifiedEventId: string;
  triggerPayload: Record<string, unknown>;
  actor: Actor;
  contextKey: string | null;
  /**
   * Identifies the event across redeliveries. The queue delivers an event again
   * when a listener failed half way; the runs it already started are not
   * started twice.
   */
  deliveryId?: string;
  /** When the event happened, if that can be a while ago. */
  occurredAt?: Date;
}

export async function handleTriggerFiring(
  args: HandleTriggerFiringArgs,
): Promise<WorkOutcome> {
  // ── Step 1: resume any waiting runs ──
  const steps: Array<() => Promise<void>> = [() => wakeWaitingRuns(args)];
  if (args.occurredAt && isTooLate({ since: args.occurredAt })) {
    await forEachSettled({ items: steps, run: (step) => step() });
    return "stale";
  }

  // ── Step 2: route to fresh runs for automations referencing this event ──
  // Resolve the enabled automations referencing this event ONCE and reuse the
  // result for step 3, instead of re-issuing the same full-table scan of
  // `automations` per firing (the eager inverse-cancel below queried it a
  // second time). The set can't change between the two steps — dispatching a
  // run doesn't enable/disable automations — so reusing it is behavior-
  // preserving and halves the per-firing automation SELECTs.
  const matches = await args.automationStore.findEnabledByTriggerEvent(
    args.qualifiedEventId,
  );

  for (const automation of matches) {
    for (const trigger of automation.definition.triggers.filter(
      (t) => t.event === args.qualifiedEventId,
    )) {
      steps.push(() =>
        maybeStartRun({
          deps: args.deps,
          automation,
          trigger,
          triggerPayload: args.triggerPayload,
          actor: args.actor,
          contextKey: args.contextKey,
          eventId: args.qualifiedEventId,
          deliveryId: args.deliveryId,
        }),
      );
    }
  }

  // ── Step 3: eager inverse-cancel ──
  // A state-change event may be the natural inverse of an armed dwell on the
  // same automation + system. The expiry re-confirm would catch
  // this anyway, but cancelling now deletes the dwell row so its queue
  // job no-ops promptly instead of waking and re-checking later.
  steps.push(() => cancelStaleDwells(args, matches));
  await forEachSettled({ items: steps, run: (step) => step() });
}

/**
 * For every automation referencing the firing event with a `for:` dwell
 * armed on the same context key, cancel the dwell when its state ended.
 * Bounded to the matching automations and skipped entirely when no
 * health client is wired (nothing to re-confirm against). The dwells of
 * entity-driven triggers end in Stage 1 (`cancelEndedDwells`).
 */
async function cancelStaleDwells(
  args: HandleTriggerFiringArgs,
  matches: LoadedAutomation[],
): Promise<void> {
  if (!args.deps.healthStateProvider || args.contextKey === null) return;

  for (const automation of matches) {
    for (const trigger of automation.definition.triggers) {
      if (!trigger.for) continue;
      const triggerId = trigger.id ?? deriveTriggerId(trigger);
      const dwell = await args.deps.dwellStore.findByKey(
        automation.id,
        triggerId,
        args.contextKey,
      );
      // Outcome dwells re-confirm through the outcome, not the health status.
      if (!dwell || dwell.armedStatus === OUTCOME_ARMED_STATUS) continue;

      if ((await stateHolds({ deps: args.deps, dwell })) === false) {
        await args.deps.dwellStore.delete(dwell.id);
        args.deps.logger.debug(
          `Canceled dwell ${dwell.id} (${automation.id}/${triggerId}): system ${args.contextKey} left status "${dwell.armedStatus}"`,
        );
      }
    }
  }
}

async function wakeWaitingRuns(args: HandleTriggerFiringArgs): Promise<void> {
  const matches = await args.deps.runStore.findWaitLocksFor(
    args.qualifiedEventId,
    args.contextKey,
  );
  await forEachSettled({
    items: matches,
    run: (lock) => resumeTriggerWait({ ...args, lock }),
  });
}

/**
 * Resume ONE run suspended on `wait_for_trigger` with the event that
 * satisfied it: evaluate the lock's filter against the event, then
 * resume the run with the event as `trigger.payload`. Shared by the
 * hook / setup path (`handleTriggerFiring`) and the entity path (Stage 2's
 * wake job, routed by Stage 1 for entity-driven trigger events), so a wait on
 * either kind of trigger behaves the same.
 */
export async function resumeTriggerWait(args: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  lock: LoadedWaitLock;
  qualifiedEventId: string;
  triggerPayload: Record<string, unknown>;
  actor: Actor;
  contextKey: string | null;
  occurredAt?: Date;
  /** The entity change behind the event, when there is one. */
  changed?: EntityChanged;
}): Promise<void> {
  const { lock } = args;
  // Load the automation so we have the definition to resume against.
  const run = await args.deps.runStore.loadRun(lock.runId);
  if (!run) return;
  const automation = await loadAutomation({
    automationStore: args.automationStore,
    automationId: run.automationId,
  });
  if (!automation) return;

  const runAs = await resolveRunAsAccount({
    deps: args.deps,
    runAs: automation.runAs,
  });
  // An event the service account may not read is not the one waited for.
  // Without an account, `resumeRun` ends the run and says why.
  const admitted =
    runAs.state === "deleted" ||
    (await admitEvent({
      deps: args.deps,
      automationId: automation.id,
      eventId: args.qualifiedEventId,
      payload: args.triggerPayload,
      entity: entityOfChange(args.changed),
      runAsAccess: runAs.access,
    }));
  if (!admitted) return;
  const payload = await visiblePayloadOf({
    trigger: args.deps.registries.triggers.getTrigger(args.qualifiedEventId),
    payload: args.triggerPayload,
    runAsAccess: runAs.access,
  });

  // Evaluate filter template if present.
  if (lock.filterTemplate) {
    const ctx = buildInitialScope({
      triggerId: "wait",
      triggerEventId: args.qualifiedEventId,
      payload,
      actor: args.actor,
      startedAt: new Date(),
    });
    await enrichScopeWithState({
      scope: ctx,
      client: args.deps.healthStateProvider,
      logger: args.deps.logger,
      contextKey: args.contextKey,
      runAsAccess: runAs.access,
    });
    try {
      const pass = evaluateCondition(lock.filterTemplate, ctx, args.deps.filters);
      if (!pass) return;
    } catch (error) {
      args.deps.logger.warn(
        `wait_for_trigger filter failed to evaluate; skipping resume: ${extractErrorMessage(error)}`,
      );
      return;
    }
  }

  await resumeRun(args.deps, {
    runId: lock.runId,
    waitLockId: lock.id,
    automation,
    waitedAtPath: lock.actionPath,
    dueAt: args.occurredAt,
    payload,
    runAs,
  });
}

/**
 * Stage-2 entry (reactive automation engine §13.3): start fresh runs for ONE
 * already-resolved automation whose trigger references `eventId`, using the
 * entity-change as the trigger payload. Mirrors the per-automation inner of
 * `handleTriggerFiring` step 2, but scoped to a single automation so the
 * Stage-2 fan-out job (one automation + one entity change) runs in isolation.
 *
 * Each matching trigger goes through `maybeStartRun` (config gate, filter,
 * dwell, concurrency mode) exactly as the hook-driven path does.
 */
export async function startRunsForAutomationEvent(args: {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  eventId: string;
  triggerPayload: Record<string, unknown>;
  actor: Actor;
  contextKey: string | null;
  /**
   * What fired an OUTCOME trigger: the entity change (Stage 2) or a target
   * membership change. Outcome triggers without a source never fire.
   */
  outcomeSource?: OutcomeSource;
  /** See {@link HandleTriggerFiringArgs.deliveryId}. */
  deliveryId?: string;
}): Promise<void> {
  await forEachSettled({
    items: args.automation.definition.triggers.filter(
      (t) => t.event === args.eventId,
    ),
    run: (trigger) =>
      maybeStartRun({
        deps: args.deps,
        automation: args.automation,
        trigger,
        triggerPayload: args.triggerPayload,
        actor: args.actor,
        contextKey: args.contextKey,
        eventId: args.eventId,
        outcomeSource: args.outcomeSource,
        deliveryId: args.deliveryId,
      }),
  });
}

interface MaybeStartRunArgs {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  trigger: Trigger;
  triggerPayload: Record<string, unknown>;
  actor: Actor;
  contextKey: string | null;
  eventId: string;
  outcomeSource?: OutcomeSource;
  deliveryId?: string;
}

/**
 * Whether an event may reach a run of this automation: its service account can
 * read everything the event tells about. Skipped quietly otherwise, since an
 * automation hears every event of its trigger's kind.
 */
async function admitEvent({
  deps,
  automationId,
  eventId,
  payload,
  entity,
  runAsAccess,
}: {
  deps: DispatchDeps;
  automationId: string;
  eventId: string;
  payload: Record<string, unknown>;
  entity: EntityReadArgs | undefined;
  runAsAccess: RunAsAccess | undefined;
}): Promise<boolean> {
  const problems = await eventReadProblems({
    deps,
    trigger: deps.registries.triggers.getTrigger(eventId),
    payload,
    entity,
    runAsAccess,
  });
  if (problems.length === 0) return true;
  deps.logger.debug(
    `Automation ${automationId} does not receive ${eventId}: ${problems.join(" ")}`,
  );
  return false;
}

/** One delivery can match several triggers of an automation: one run for each. */
function dispatchKeyOf({
  deliveryId,
  triggerId,
}: {
  deliveryId: string | undefined;
  triggerId: string;
}): string | undefined {
  return deliveryId === undefined ? undefined : `${deliveryId}:${triggerId}`;
}

/**
 * Outcome trigger gate: target membership, edge and behavior decide whether
 * this change fires, and the run's payload / context key come from the gate.
 * Returns the args to continue with, or undefined to stop.
 */
async function applyOutcomeGate({
  input,
  readable,
}: {
  input: MaybeStartRunArgs;
  readable: boolean;
}): Promise<MaybeStartRunArgs | undefined> {
  const triggerId = input.trigger.id ?? deriveTriggerId(input.trigger);
  if (!input.outcomeSource) {
    input.deps.logger.debug(
      `Outcome trigger ${input.automation.id}/${triggerId} fired without an entity change; skipping`,
    );
    return;
  }
  const verdict = await evaluateOutcomeGate({
    deps: input.deps,
    automation: input.automation,
    trigger: input.trigger,
    triggerId,
    source: input.outcomeSource,
    basePayload: input.triggerPayload,
    readable,
    dispatchKey: dispatchKeyOf({ deliveryId: input.deliveryId, triggerId }),
  });
  if (!verdict.fire) {
    if (verdict.cancelDwellContextKey !== undefined && input.trigger.for) {
      await input.deps.dwellStore.deleteByKey(
        input.automation.id,
        triggerId,
        verdict.cancelDwellContextKey,
      );
    }
    input.deps.logger.debug(
      `Outcome trigger ${input.automation.id}/${triggerId} not firing: ${verdict.reason}`,
    );
    return;
  }
  return {
    ...input,
    triggerPayload: verdict.payload,
    contextKey: verdict.contextKey,
  };
}

async function maybeStartRun(rawInput: MaybeStartRunArgs): Promise<void> {
  const registered = rawInput.deps.registries.triggers.getTrigger(
    rawInput.eventId,
  );
  // Structured config gate (e.g. numeric_state's above/below threshold).
  // Runs before the operator's template filter. A registered trigger that
  // declares `evaluateConfig` decides per-automation whether this payload
  // fires, using the trigger's typed `config`. For an outcome trigger the
  // outcome gate below decides instead.
  if (!registered?.outcome && registered?.evaluateConfig) {
    let pass: boolean;
    try {
      pass = await registered.evaluateConfig({
        payload: rawInput.triggerPayload,
        config: rawInput.trigger.config,
      });
    } catch (error) {
      rawInput.deps.logger.warn(
        `Trigger config gate threw; skipping firing: ${extractErrorMessage(error)}`,
      );
      return;
    }
    if (!pass) return;
  }

  // Everything from here on (filter, window, dwell, conditions, the run) sees
  // the event and live state, so the service account's access comes first. A
  // missing or deleted account goes on: `dispatchTrigger` records why.
  const runAs = await resolveRunAsAccount({
    deps: rawInput.deps,
    runAs: rawInput.automation.runAs,
  });
  const readable =
    runAs.state !== "found" ||
    (await admitEvent({
      deps: rawInput.deps,
      automationId: rawInput.automation.id,
      eventId: rawInput.eventId,
      payload: rawInput.triggerPayload,
      entity: entityOfChange(
        rawInput.outcomeSource?.kind === "change"
          ? rawInput.outcomeSource.changed
          : undefined,
      ),
      runAsAccess: runAs.access,
    }));
  if (!registered?.outcome) {
    if (readable) await startAdmittedRun({ input: rawInput, registered, runAs });
    return;
  }

  // Without its account an outcome cannot be read, so the gate would only skip.
  // The automation is broken, and its history has to say so.
  if (runAs.state === "deleted") {
    await recordDeletedRunAs({ input: rawInput, registered, runAs });
    return;
  }

  // After the access check: a gate that fires has claimed the period (`first` /
  // `all`). The systems it adds to the payload are readable ones.
  const gated = await applyOutcomeGate({ input: rawInput, readable });
  if (!gated) return;
  try {
    await startAdmittedRun({ input: gated, registered, runAs });
  } catch (error) {
    // Give the claim back, so the next delivery can fire. A run that did start
    // is not started twice (`dispatchKey`).
    if ((gated.trigger.behavior ?? "each") !== "each") {
      await gated.deps.outcomes?.latchStore.delete({
        automationId: gated.automation.id,
        triggerId: gated.trigger.id ?? deriveTriggerId(gated.trigger),
      });
    }
    throw error;
  }
}

/** A failed run that says the service account is gone. */
async function recordDeletedRunAs({
  input,
  registered,
  runAs,
}: {
  input: MaybeStartRunArgs;
  registered: RegisteredTrigger;
  runAs: RunAsAccount;
}): Promise<void> {
  const triggerId = input.trigger.id ?? deriveTriggerId(input.trigger);
  await respectConcurrencyMode({
    deps: input.deps,
    automation: input.automation,
    triggerId,
    eventId: input.eventId,
    triggerPayload: await visiblePayloadOf({
      trigger: registered,
      payload: input.triggerPayload,
      runAsAccess: undefined,
    }),
    actor: input.actor,
    contextKey: input.contextKey,
    dispatchKey: dispatchKeyOf({ deliveryId: input.deliveryId, triggerId }),
    runAs,
    problem: RUN_AS_DELETED_ERROR,
  });
}

/** The rest of {@link maybeStartRun}, for an event the account may receive. */
async function startAdmittedRun({
  input,
  registered,
  runAs,
}: {
  input: MaybeStartRunArgs;
  registered: RegisteredTrigger | undefined;
  runAs: RunAsAccount;
}): Promise<void> {
  // Per-automation payload projection: everything downstream (filter,
  // window, dwell, conditions, the run's `trigger.payload`) sees the
  // projected payload.
  const projected = await projectTriggerPayload({ input, registered });
  if (!projected) return;
  const args: MaybeStartRunArgs = {
    ...projected,
    triggerPayload: await visiblePayloadOf({
      trigger: registered,
      payload: projected.triggerPayload,
      runAsAccess: runAs.access,
    }),
  };
  const dispatchKey = dispatchKeyOf({
    deliveryId: args.deliveryId,
    triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
  });

  // The event is not dropped without a trace: a failed run says why.
  const recordProblem = (problem: string) =>
    respectConcurrencyMode({
      deps: args.deps,
      automation: args.automation,
      triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
      eventId: args.eventId,
      triggerPayload: args.triggerPayload,
      actor: args.actor,
      contextKey: args.contextKey,
      dispatchKey,
      runAs,
      problem,
    });

  // Trigger-level filter gates BOTH the immediate run and arming a dwell.
  // (Conditions, by contrast, gate the run itself and are evaluated at
  // fire time so a dwell re-checks them after the duration.)
  if (args.trigger.filter) {
    const filterScope = buildInitialScope({
      triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
      triggerEventId: args.eventId,
      payload: args.triggerPayload,
      actor: args.actor,
      startedAt: new Date(),
      subject: resolveRunSubject({ trigger: registered, payload: args.triggerPayload }),
    });
    await enrichScopeWithState({
      scope: filterScope,
      client: args.deps.healthStateProvider,
      logger: args.deps.logger,
      contextKey: args.contextKey,
      usesState: args.automation.definition.uses_state,
      transitionWindowMinutes: args.automation.definition.state_window_minutes,
      runAsAccess: runAs.access,
    });
    let pass: boolean;
    try {
      pass = evaluateCondition(
        args.trigger.filter,
        filterScope,
        args.deps.filters,
      );
    } catch (error) {
      await recordProblem(
        `The filter of the trigger could not be evaluated: ${extractErrorMessage(error)}`,
      );
      return;
    }
    if (!pass) return;
  }

  // Windowed-count / rate gate — runs AFTER the structured config gate + the
  // operator's `filter` (so only QUALIFYING occurrences count) and BEFORE the
  // `for:` dwell (so a window can compose with a dwell). Records this
  // occurrence in the durable append log and counts rows in the trailing
  // window; fires per the re-fire policy.
  //
  // Cross-pod: an emission is recorded once (`dispatchKey`), and the COUNT is a
  // pure DB read, so every pod agrees on whether the threshold
  // was crossed (state-and-scale rule). No process-local state.
  if (args.trigger.window) {
    // Partition key the count buckets by. Defaults to the trigger's built-in
    // context key (e.g. systemId); `partitionBy` overrides it with a bare
    // expression evaluated against the SAME scope `filter` uses. An
    // empty/undefined result or an eval error falls back to the built-in key
    // (never accidental global counting).
    const partitionKey = await resolvePartitionKey({
      ...args,
      runAsAccess: runAs.access,
    });
    // An error is thrown: the event is counted when it is delivered again.
    const fired = await args.deps.windowStore.recordAndCount({
        automationId: args.automation.id,
        triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
        eventId: args.eventId,
        contextKey: partitionKey,
        dispatchKey,
        occurredAt: new Date(),
        windowMinutes: args.trigger.window.minutes,
        threshold: args.trigger.window.count,
        refire: args.trigger.window.refire,
      });
    if (!fired) return;
  }

  // `for:` dwell — arm (or re-arm) instead of starting the run now. The
  // run starts only if the matched state still holds after the duration.
  if (args.trigger.for) {
    const { problem } = await armDwell({
      deps: args.deps,
      automation: args.automation,
      trigger: args.trigger,
      triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
      eventId: args.eventId,
      contextKey: args.contextKey,
      triggerPayload: args.triggerPayload,
      actor: args.actor,
      // Outcome dwells re-confirm through the outcome at expiry.
      armedStatus: registered?.outcome ? OUTCOME_ARMED_STATUS : undefined,
      changed:
        args.outcomeSource?.kind === "change"
          ? args.outcomeSource.changed
          : undefined,
    });
    if (problem === undefined) return;
    await recordProblem(problem);
    return;
  }

  await startRunRespectingMode({
    deps: args.deps,
    automation: args.automation,
    trigger: args.trigger,
    triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
    eventId: args.eventId,
    contextKey: args.contextKey,
    triggerPayload: args.triggerPayload,
    actor: args.actor,
    dispatchKey,
    runAs,
    admitted: true,
  });
}

/**
 * Evaluate the automation's pre-run conditions (against freshly-enriched
 * scope) and, if they pass, dispatch a run honoring the concurrency
 * mode. Shared by the immediate trigger path and the dwell-fire path
 * (so a dwell re-checks conditions at expiry, not at arm time).
 */
export const startRunRespectingMode: StartRunFromDwell = async (args) => {
  // A dwell ends long after its event was admitted, and the service account may
  // have lost access since.
  const { runAs } = args;
  if (!args.admitted && runAs.state === "found") {
    const trigger = args.deps.registries.triggers.getTrigger(args.eventId);
    const admitted = await admitEvent({
      deps: args.deps,
      automationId: args.automation.id,
      eventId: args.eventId,
      payload: args.triggerPayload,
      entity: await entityOfPayload({
        deps: args.deps,
        trigger,
        payload: args.triggerPayload,
      }),
      runAsAccess: runAs.access,
    });
    if (!admitted) return;
    args = {
      ...args,
      triggerPayload: await visiblePayloadOf({
        trigger,
        payload: args.triggerPayload,
        runAsAccess: runAs.access,
      }),
    };
  }
  // Top-level conditions gate the run, evaluated against enriched scope.
  if (args.automation.definition.conditions.length > 0) {
    const gateScope = buildInitialScope({
      triggerId: args.triggerId,
      triggerEventId: args.eventId,
      payload: args.triggerPayload,
      actor: args.actor,
      startedAt: new Date(),
      // The same subject the run will get, so a gate condition on "this
      // run's system" reads the systems the run is about.
      subject: resolveRunSubject({
        trigger: args.deps.registries.triggers.getTrigger(args.eventId),
        payload: args.triggerPayload,
      }),
    });
    // Conditions may gate on what an earlier run produced for this context
    // (e.g. "only if this issue already has an incident").
    await seedContextArtifacts({
      scope: gateScope,
      deps: args.deps,
      automationId: args.automation.id,
      contextKey: args.contextKey,
    });
    await enrichScopeWithState({
      scope: gateScope,
      client: args.deps.healthStateProvider,
      logger: args.deps.logger,
      contextKey: args.contextKey,
      usesState: args.automation.definition.uses_state,
      transitionWindowMinutes: args.automation.definition.state_window_minutes,
      runAsAccess: runAs.access,
    });
    // Outcome conditions among the gate conditions read their targets now.
    await enrichRunScopeWithOutcomes({
      scope: gateScope,
      deps: args.deps,
      automation: args.automation,
      conditions: args.automation.definition.conditions.flatMap((condition) =>
        outcomeConditionsIn(condition).map((found) => found.body),
      ),
    });
    for (const [index, condition] of args.automation.definition.conditions.entries()) {
      try {
        const pass = evaluateCondition(
          condition,
          gateScope,
          args.deps.filters,
        );
        if (!pass) return;
      } catch (error) {
        // Not "the condition is not met": the automation would never run, and
        // nothing would say why.
        await respectConcurrencyMode({
          ...args,
          problem: `Condition ${index + 1} could not be evaluated: ${extractErrorMessage(error)}`,
        });
        return;
      }
    }
  }

  await respectConcurrencyMode(args);
};

interface RespectConcurrencyArgs
  extends Omit<Parameters<StartRunFromDwell>[0], "trigger"> {
  /** See `DispatchTriggerArgs.problem`; such a run is recorded in any mode. */
  problem?: string;
}

async function respectConcurrencyMode(
  args: RespectConcurrencyArgs,
): Promise<void> {
  const { deps, automation } = args;
  const prepared = await prepareRun(deps, {
    automation,
    triggerId: args.triggerId,
    triggerEventId: args.eventId,
    payload: args.triggerPayload,
    actor: args.actor,
    contextKey: args.contextKey,
    dispatchKey: args.dispatchKey,
    dwellId: args.dwellId,
    runAs: args.runAs,
    problem: args.problem,
  });

  const scopeKey = concurrencyScopeKey({
    definition: automation.definition,
    contextKey: args.contextKey,
  });

  // Serialize the check-then-create. Without a lock, two concurrent fires
  // (two trigger events, a dwell-fire racing a fresh fire, or two pods) can
  // both read "no active run" and both `dispatchTrigger`, double-running a
  // `single`-mode automation. The lock is keyed on (automationId, scope) so
  // it doesn't serialize unrelated automations or distinct context keys, and it
  // ends with the insert: a run that executes is an active run the next event
  // sees, and a lock held that long would exhaust the lock connections.
  const lockKey = concurrencyLockKey({ automationId: automation.id, scopeKey });
  const create = () => createRunIfAllowed({ args, scopeKey, prepared });
  const created = await (deps.withConcurrencyLock
    ? deps.withConcurrencyLock(lockKey, create)
    : create());
  if (created === undefined) return;
  if (created.kind === "queued") {
    // After the lock: the run before it may have ended meanwhile.
    await deps.requestQueueDrain?.({ automationId: automation.id });
    return;
  }
  const { runId } = created;
  try {
    await prepared.execute({ runId });
  } catch (error) {
    // The event is handled, the run exists. The sweeper continues it.
    deps.logger.warn(
      `Run ${runId} of automation ${automation.id} was interrupted and will be continued: ${extractErrorMessage(error)}`,
    );
  }
}

type CreatedRun =
  | { kind: "started"; runId: string }
  /** Waits for the run before it. */
  | { kind: "queued" };

/** Create the run unless the mode says no. Runs under the concurrency lock. */
async function createRunIfAllowed({
  args,
  scopeKey,
  prepared,
}: {
  args: RespectConcurrencyArgs;
  scopeKey: string | null | undefined;
  prepared: PreparedRun;
}): Promise<CreatedRun | undefined> {
  const { id: automationId, definition } = args.automation;
  // Before the mode: `restart` would cancel the very run this delivery started.
  if (
    args.dispatchKey !== undefined &&
    (await args.deps.runStore.hasRunFor({
      automationId,
      dispatchKey: args.dispatchKey,
    }))
  ) {
    args.deps.logger.debug(
      `Skipping trigger for ${automationId}: this delivery already started its run`,
    );
    return;
  }
  let queued = false;
  let full: FullQueue | undefined;
  switch (args.problem === undefined ? definition.mode : undefined) {
    case "single": {
      const active = await args.deps.runStore.hasActiveRun(
        automationId,
        scopeKey,
      );
      if (active) {
        args.deps.logger.debug(
          `Skipping trigger for ${automationId} — single mode and a run is active`,
        );
        await args.deps.runStore.recordSkippedEvent(automationId);
        return;
      }
      break;
    }
    case "parallel": {
      const count = await args.deps.runStore.countActiveRuns(
        automationId,
        scopeKey,
      );
      if (count >= definition.max_runs) {
        args.deps.logger.debug(
          `Skipping trigger for ${automationId} — parallel limit reached (${count}/${definition.max_runs})`,
        );
        await args.deps.runStore.recordSkippedEvent(automationId);
        return;
      }
      break;
    }
    case "queued": {
      // One run of a bucket at a time. Runs that wait count as active, so a
      // new event cannot pass them.
      queued = await args.deps.runStore.hasActiveRun(automationId, scopeKey);
      if (queued) {
        full = await fullQueue({
          runStore: args.deps.runStore,
          automationId,
          scopeKey,
        });
      }
      break;
    }
    case "restart": {
      const cancelled = await args.deps.runStore.cancelActiveRuns(
        automationId,
        "restart — superseded by newer trigger",
        scopeKey,
      );
      if (cancelled.length > 0) {
        args.deps.logger.debug(
          `Restart mode: canceled ${cancelled.length} prior run(s) for ${automationId}`,
        );
      }
      break;
    }
  }

  try {
    if (full !== undefined) {
      // A flapping source is counted; the run list gets one run per filled queue.
      await args.deps.runStore.recordSkippedEvent(automationId);
      const recorded = await args.deps.runStore.hasQueueFullRun({
        automationId,
        ...full,
      });
      if (!recorded) await prepared.skip({ reason: full.reason });
      return;
    }
    if (queued) {
      await prepared.enqueue();
      return { kind: "queued" };
    }
    return { kind: "started", runId: await prepared.create() };
  } catch (error) {
    if (!(error instanceof DwellGoneError)) throw error;
    args.deps.logger.debug(`Skipping trigger for ${automationId}: ${error.message}`);
    return;
  }
}

// Suppress unused warning for renderString — the helper is exported via
// scope.ts and used by the engine's primitives; trigger-subscriber
// doesn't currently render templates beyond conditions, but the import
// is convenient for future filter expressions.
void renderString;

/**
 * Resolve the partition key the windowed-count gate buckets the occurrence
 * count by.
 *
 *  - No `window.partitionBy` → the trigger's built-in context key
 *    (`args.contextKey`, e.g. systemId). Existing behavior, unchanged.
 *  - `window.partitionBy` set → evaluate it as a BARE expression (same flavor
 *    as `filter`, no `{{ }}`) against the SAME scope `filter` uses, then
 *    coerce the result to a string.
 *  - The evaluated value is null/undefined/empty, OR evaluation throws →
 *    fall back to `args.contextKey` (never accidental global counting). An
 *    eval error is logged, matching the gate's fail-open posture.
 */
async function resolvePartitionKey(
  args: MaybeStartRunArgs & { runAsAccess: RunAsAccess | undefined },
): Promise<string | null> {
  const expression = args.trigger.window?.partitionBy;
  if (expression === undefined) return args.contextKey;

  const scope = buildInitialScope({
    triggerId: args.trigger.id ?? deriveTriggerId(args.trigger),
    triggerEventId: args.eventId,
    payload: args.triggerPayload,
    actor: args.actor,
    startedAt: new Date(),
    subject: resolveRunSubject({
      trigger: args.deps.registries.triggers.getTrigger(args.eventId),
      payload: args.triggerPayload,
    }),
  });
  await enrichScopeWithState({
    scope,
    client: args.deps.healthStateProvider,
    logger: args.deps.logger,
    contextKey: args.contextKey,
    usesState: args.automation.definition.uses_state,
    transitionWindowMinutes: args.automation.definition.state_window_minutes,
    runAsAccess: args.runAsAccess,
  });
  try {
    const value = evaluate(parseCondition(expression), scope, {
      filters: args.deps.filters,
    });
    if (value === null || value === undefined) return args.contextKey;
    const key = String(value).trim();
    return key.length > 0 ? key : args.contextKey;
  } catch (error) {
    args.deps.logger.warn(
      `Trigger window partitionBy failed to evaluate; falling back to the built-in context key: ${extractErrorMessage(error)}`,
    );
    return args.contextKey;
  }
}

/**
 * The id of a trigger without an assigned one, from its event. Two triggers may
 * end up with one id; validation refuses that where state is kept by id
 * (`duplicateTriggerIdIssues`).
 */
export function deriveTriggerId(trigger: Pick<Trigger, "event">): string {
  return triggerIdOfEvent(trigger.event);
}
