import { testPluginMetadata, Versioned } from "@checkstack/common";
/**
 * In-memory test fixtures for the dispatch engine.
 *
 * Provides minimal implementations of `RunStore`, `ArtifactStore`, and
 * registries so engine tests can run without a real database or queue.
 */
import { defineAction, defineArtifactType, type DefinedActionOf } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { z } from "zod";
import type { RpcClient } from "@checkstack/backend-api";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";

import { createActionRegistry, type ActionRegistry } from "../action-registry";
import {
  createArtifactTypeRegistry,
  type ArtifactTypeRegistry,
} from "../artifact-type-registry";
import { createTriggerRegistry, type TriggerRegistry } from "../trigger-registry";
import type { ArtifactStore, PersistedArtifact } from "../artifact-store";

import { DwellGoneError } from "./types";
import type {
  CreateRunInput,
  CreateStepInput,
  CreateWaitLockInput,
  CreateWaitLockWithRefsInput,
  DispatchDeps,
  DwellStore,
  LoadedDwell,
  LoadedRun,
  LoadedWaitLock,
  QueuedRun,
  RecordWindowInput,
  RunStore,
  UpsertDwellInput,
  WindowStore,
} from "./types";
import type { RunStateSnapshot, RunStateStore } from "./run-state-store";

const isActive = (run: LoadedRun) =>
  ["pending", "running", "waiting"].includes(run.status);

export function createInMemoryRunStore(opts?: {
  /**
   * Called with the ids of runs cancelled by `cancelActiveRuns`, so a
   * caller (makeDispatchDeps) can clear the corresponding run-state rows -
   * faithfully modeling the real store, which deletes wait locks AND
   * run-state in the same operation.
   */
  onCancel?: (cancelledRunIds: string[]) => void;
  /** Called with the initial state `createRun` stores with the run. */
  onCreate?: (args: { runId: string } & NonNullable<CreateRunInput["initialState"]>) => void;
  /** Delete the dwell a run is for; false when it is gone. */
  takeDwell?: (dwellId: string) => boolean;
}): {
  store: RunStore;
  runs: Map<string, LoadedRun>;
  steps: Array<{
    id: string;
    runId: string;
    actionPath: string;
    actionId: string | null;
    actionKind: string;
    providerActionId: string | null;
    status: string;
    attempts: number;
    errorMessage?: string;
    resultPayload?: Record<string, unknown>;
  }>;
  waitLocks: Map<string, LoadedWaitLock>;
  /** Wake-index rows keyed by wait-lock id → set of refs (reactive §8). */
  wakeRefs: Map<string, Set<string>>;
} {
  const runs = new Map<string, LoadedRun>();
  const steps: Array<{
    id: string;
    runId: string;
    actionPath: string;
    actionId: string | null;
    actionKind: string;
    providerActionId: string | null;
    status: string;
    attempts: number;
    errorMessage?: string;
    resultPayload?: Record<string, unknown>;
  }> = [];
  const waitLocks = new Map<string, LoadedWaitLock>();
  const wakeRefs = new Map<string, Set<string>>();
  const onCancel = opts?.onCancel;
  const dispatchKeys = new Set<string>();
  /** What a waiting run keeps beside its row, in arrival order. */
  const queuedEvents = new Map<
    string,
    Pick<QueuedRun, "queuedEvent" | "triggerPayloadVersion">
  >();
  const waiting = (automationId: string, contextKey?: string | null) =>
    [...runs.values()].filter(
      (r) =>
        r.automationId === automationId &&
        r.status === "pending" &&
        (contextKey === undefined || r.contextKey === contextKey),
    );
  let runCounter = 0;
  let stepCounter = 0;
  let lockCounter = 0;

  const store: RunStore = {
    async hasRunFor({ automationId, dispatchKey }) {
      return dispatchKeys.has(`${automationId}:${dispatchKey}`);
    },
    async createRun(input: CreateRunInput): Promise<string> {
      if (input.dwellId !== undefined && opts?.takeDwell?.(input.dwellId) === false) {
        throw new DwellGoneError({ dwellId: input.dwellId });
      }
      if (input.dispatchKey !== undefined) {
        dispatchKeys.add(`${input.automationId}:${input.dispatchKey}`);
      }
      const id = `run-${++runCounter}`;
      runs.set(id, {
        id,
        automationId: input.automationId,
        triggerId: input.triggerId,
        triggerEventId: input.triggerEventId,
        triggerPayload: input.triggerPayload,
        contextKey: input.contextKey,
        subject: input.subject ?? { systems: [] },
        status: input.skipped === undefined ? (input.queued ? "pending" : "running") : "skipped",
        errorMessage: input.skipped ?? null,
        startedAt: new Date(),
        finishedAt: input.skipped === undefined ? null : new Date(),
      });
      if (input.queued) {
        queuedEvents.set(id, {
          queuedEvent: input.queued,
          triggerPayloadVersion: input.triggerPayloadVersion ?? 1,
        });
      }
      if (input.initialState) opts?.onCreate?.({ runId: id, ...input.initialState });
      return id;
    },
    async updateRunSubject(runId, subject) {
      const r = runs.get(runId);
      if (r) r.subject = subject;
    },
    async updateRunStatus(runId, status, errorMessage) {
      const r = runs.get(runId);
      if (!r || !isActive(r)) return false;
      r.status = status;
      r.errorMessage = errorMessage ?? null;
      r.finishedAt = ["success", "failed", "cancelled", "skipped"].includes(
        status,
      )
        ? new Date()
        : null;
      return true;
    },
    async loadRun(runId) {
      return runs.get(runId);
    },
    async countActiveRuns(automationId, contextKey?) {
      let count = 0;
      for (const r of runs.values()) {
        if (
          r.automationId === automationId &&
          ["pending", "running", "waiting"].includes(r.status) &&
          (contextKey === undefined || r.contextKey === contextKey)
        ) {
          count += 1;
        }
      }
      return count;
    },
    async hasActiveRun(automationId, contextKey?) {
      return (await this.countActiveRuns(automationId, contextKey)) > 0;
    },
    async cancelActiveRuns(automationId, reason, contextKey?) {
      const cancelled: string[] = [];
      for (const r of runs.values()) {
        if (
          r.automationId === automationId &&
          ["pending", "running", "waiting"].includes(r.status) &&
          (contextKey === undefined || r.contextKey === contextKey)
        ) {
          r.status = "cancelled";
          r.errorMessage = reason;
          r.finishedAt = new Date();
          cancelled.push(r.id);
        }
      }
      // Faithful model of the real store: tear down the cancelled runs'
      // wait locks in the same operation so a later wake can't resurrect
      // them. (Run-state clearing happens via the optional hook wired in
      // makeDispatchDeps.)
      if (cancelled.length > 0) {
        for (const [id, lock] of waitLocks) {
          if (cancelled.includes(lock.runId)) {
            waitLocks.delete(id);
            wakeRefs.delete(id);
          }
        }
        onCancel?.(cancelled);
      }
      return cancelled;
    },

    async hasQueueFullRun({ automationId, contextKey, reason }) {
      const all = [...runs.values()];
      const [oldest] = waiting(automationId, contextKey);
      return (
        oldest !== undefined &&
        all
          .slice(all.indexOf(oldest))
          .some((r) => r.status === "skipped" && r.errorMessage === reason)
      );
    },
    async recordSkippedEvent() {
      // Counted on the automation row, which this fixture does not keep.
    },
    async countQueuedRuns(automationId, contextKey) {
      return waiting(automationId, contextKey).length;
    },
    async listQueuedContextKeys(automationId) {
      return [...new Set(waiting(automationId).map((r) => r.contextKey))];
    },
    async nextQueuedRun({ automationId, contextKey }) {
      const [next] = waiting(automationId, contextKey);
      const event = next && queuedEvents.get(next.id);
      return next && event && { ...next, ...event };
    },
    async claimQueuedRun({ runId, startedAt, triggerPayload, initialState }) {
      const r = runs.get(runId);
      if (r?.status !== "pending") return false;
      Object.assign(r, { status: "running", startedAt, triggerPayload });
      opts?.onCreate?.({ runId, ...initialState });
      return true;
    },
    async cancelQueuedRuns({ automationId, reason }) {
      const canceled = waiting(automationId);
      for (const r of canceled) {
        Object.assign(r, { status: "cancelled", errorMessage: reason, finishedAt: new Date() });
      }
      return canceled.length;
    },
    async findAutomationsWithQueuedRuns() {
      return [
        ...new Set(
          [...runs.values()].filter((r) => r.status === "pending").map((r) => r.automationId),
        ),
      ];
    },

    async createStep(input: CreateStepInput) {
      const id = `step-${++stepCounter}`;
      steps.push({
        id,
        runId: input.runId,
        actionPath: input.actionPath,
        actionId: input.actionId,
        actionKind: input.actionKind,
        providerActionId: input.providerActionId,
        status: "running",
        attempts: 1,
      });
      return id;
    },
    async updateStep(stepId, patch) {
      const step = steps.find((s) => s.id === stepId);
      if (!step) return;
      step.status = patch.status;
      step.errorMessage = patch.errorMessage;
      step.resultPayload = patch.resultPayload;
      if (patch.incrementAttempts) step.attempts += 1;
    },
    async findStepByPath(runId, actionPath) {
      const matches = steps.filter(
        (s) => s.runId === runId && s.actionPath === actionPath,
      );
      const last = matches.at(-1);
      if (!last) return;
      return {
        id: last.id,
        runId: last.runId,
        actionPath: last.actionPath,
        actionId: last.actionId,
        actionKind: last.actionKind,
        status: last.status,
        attempts: last.attempts,
        errorMessage: last.errorMessage ?? null,
        resultPayload: last.resultPayload ?? null,
        startedAt: new Date(),
        finishedAt: null,
      };
    },

    async createWaitLock(input: CreateWaitLockInput) {
      const id = `lock-${++lockCounter}`;
      waitLocks.set(id, {
        id,
        runId: input.runId,
        actionPath: input.actionPath,
        kind: input.kind,
        eventId: input.eventId,
        contextKey: input.contextKey,
        filterTemplate: input.filterTemplate,
        timeoutAt: input.timeoutAt,
        waitConfig: input.waitConfig ?? null,
        wokenAt: null,
        wakePayload: null,
        createdAt: new Date(),
      });
      return id;
    },
    async createWaitLockWithWakeRefs(input: CreateWaitLockWithRefsInput) {
      const id = `lock-${++lockCounter}`;
      waitLocks.set(id, {
        id,
        runId: input.runId,
        actionPath: input.actionPath,
        kind: "until",
        eventId: input.eventId,
        contextKey: input.contextKey,
        filterTemplate: null,
        timeoutAt: input.timeoutAt,
        waitConfig: input.waitConfig,
        wokenAt: null,
        wakePayload: null,
        createdAt: new Date(),
      });
      wakeRefs.set(id, new Set(input.wakeRefs));
      return id;
    },
    async loadWaitLock(id) {
      return waitLocks.get(id);
    },
    async findWaitLocksFor(eventId, contextKey) {
      const matches: LoadedWaitLock[] = [];
      for (const lock of waitLocks.values()) {
        if (lock.eventId === eventId && lock.contextKey === contextKey) {
          matches.push(lock);
        }
      }
      return matches;
    },
    async findWaitLocksByWakeRef(ref) {
      const colon = ref.indexOf(":");
      const kind = colon === -1 ? ref : ref.slice(0, colon);
      const wildcard = `${kind}:*`;
      const matches: LoadedWaitLock[] = [];
      for (const [lockId, refs] of wakeRefs) {
        const lock = waitLocks.get(lockId);
        if (!lock || lock.kind !== "until") continue;
        if (refs.has(ref) || refs.has(wildcard)) matches.push(lock);
      }
      return matches;
    },
    async findWaitLocksByKind(kind) {
      return [...waitLocks.values()].filter((lock) => lock.kind === kind);
    },
    async findWaitLocksByRun(runId) {
      return [...waitLocks.values()].filter((lock) => lock.runId === runId);
    },
    async deleteWaitLock(id) {
      waitLocks.delete(id);
      wakeRefs.delete(id);
    },
    async markWaitLockWoken({ id, wokenAt, payload }) {
      const lock = waitLocks.get(id);
      if (lock && lock.wokenAt === null) {
        waitLocks.set(id, { ...lock, wokenAt, wakePayload: payload ?? null });
      }
      return waitLocks.get(id);
    },
    async findWokenWaitLocks() {
      return [...waitLocks.values()].filter(
        (lock) => lock.wokenAt !== null && runs.get(lock.runId)?.status === "waiting",
      );
    },
    async sweepExpiredWaitLocks(now) {
      const expired: LoadedWaitLock[] = [];
      for (const lock of waitLocks.values()) {
        if (lock.timeoutAt && lock.timeoutAt.getTime() <= now.getTime()) {
          expired.push(lock);
        }
      }
      return expired;
    },
  };

  return { store, runs, steps, waitLocks, wakeRefs };
}

export function createInMemoryArtifactStore(): {
  store: ArtifactStore;
  artifacts: PersistedArtifact[];
} {
  const artifacts: PersistedArtifact[] = [];
  let counter = 0;

  const store: ArtifactStore = {
    async record(input) {
      const artifact: PersistedArtifact = {
        id: `artifact-${++counter}`,
        automationId: input.automationId,
        runId: input.runId,
        stepId: input.stepId,
        actionId: input.actionId,
        artifactType: input.artifactType,
        data: input.data,
        schemaVersion: input.schemaVersion ?? 1,
        contextKey: input.contextKey,
        key: input.key,
        lifecycleEntity: input.lifecycleEntity,
        closedAt: null,
        createdAt: new Date(),
      };
      artifacts.push(artifact);
      return artifact;
    },
    async findLatestByTypes(input) {
      const wanted = new Set(input.artifactTypes);
      const byType = new Map<string, PersistedArtifact>();
      const rows = artifacts
        .filter((a) => a.automationId === input.automationId)
        .filter((a) => wanted.has(a.artifactType))
        .filter((a) =>
          "contextKey" in input
            ? a.contextKey === input.contextKey
            : a.runId === input.runId,
        )
        .filter((a) => a.closedAt === null)
        .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      for (const row of rows) {
        if (!byType.has(row.artifactType)) byType.set(row.artifactType, row);
      }
      return byType;
    },
    async findLatestPerAction(input) {
      const byAction = new Map<string, PersistedArtifact>();
      const rows = artifacts
        .filter((a) => a.automationId === input.automationId)
        .filter((a) => a.contextKey === input.contextKey)
        .filter((a) => a.actionId !== null)
        .filter((a) => a.closedAt === null)
        // Newest first; ties (same millisecond) resolved by insertion order.
        .map((a, index) => ({ a, index }))
        .toSorted(
          (x, y) =>
            y.a.createdAt.getTime() - x.a.createdAt.getTime() || y.index - x.index,
        );
      for (const { a } of rows) {
        if (a.actionId && !byAction.has(a.actionId)) byAction.set(a.actionId, a);
      }
      return [...byAction.values()];
    },
    async findLatest(input) {
      const inState = (a: PersistedArtifact) =>
        input.state === "any" ||
        (input.state === "open" ? a.closedAt === null : a.closedAt !== null);
      const inSource = (a: PersistedArtifact) => {
        if (input.source.kind === "automation") {
          return a.automationId === input.source.automationId;
        }
        const { scope } = input.source;
        return scope.kind === "all"
          ? !scope.except.includes(a.automationId)
          : scope.ids.includes(a.automationId);
      };
      return artifacts
        .map((a, index) => ({ a, index }))
        .filter(({ a }) => a.artifactType === input.artifactType)
        .filter(({ a }) => inSource(a) && inState(a))
        .filter(
          ({ a }) => input.keys === undefined || (a.key !== null && input.keys.includes(a.key)),
        )
        .toSorted(
          (x, y) =>
            y.a.createdAt.getTime() - x.a.createdAt.getTime() || y.index - x.index,
        )[0]?.a;
    },
    async getById(artifactId) {
      return artifacts.find((a) => a.id === artifactId);
    },
    async close({ artifactId, automationId }) {
      const a = artifacts.find(
        (x) => x.id === artifactId && x.automationId === automationId,
      );
      if (!a || a.closedAt !== null) return false;
      a.closedAt = new Date();
      return true;
    },
    async closeByLifecycleEntity({ markers, artifactTypes }) {
      let closed = 0;
      for (const a of artifacts) {
        if (
          a.closedAt === null &&
          a.lifecycleEntity !== null &&
          markers.includes(a.lifecycleEntity) &&
          artifactTypes.includes(a.artifactType)
        ) {
          a.closedAt = new Date();
          closed += 1;
        }
      }
      return closed;
    },
    async backfillLifecycleEntity({ artifactType, entityKind, idField }) {
      const out: Array<{ id: string; entityId: string }> = [];
      for (const a of artifacts) {
        const entityId = a.data[idField];
        if (
          a.artifactType === artifactType &&
          a.lifecycleEntity === null &&
          a.closedAt === null &&
          typeof entityId === "string" &&
          entityId.length > 0
        ) {
          a.lifecycleEntity = `${entityKind}:${entityId}`;
          out.push({ id: a.id, entityId });
        }
      }
      return out;
    },
    async openLifecycleEntityIds({ artifactType, entityKind }) {
      const prefix = `${entityKind}:`;
      const ids = new Set<string>();
      for (const a of artifacts) {
        if (
          a.artifactType === artifactType &&
          a.closedAt === null &&
          a.lifecycleEntity?.startsWith(prefix)
        ) {
          ids.add(a.lifecycleEntity.slice(prefix.length));
        }
      }
      return [...ids];
    },
    async list() {
      throw new Error("list is not supported by the in-memory artifact store");
    },
  };

  return { store, artifacts };
}

/** What a value is once it was stored: a copy. */
function stored<T>(value: T): T {
  return structuredClone(value);
}

/** The state row of a run that waits (or was left behind), to seed a test with. */
export function runStateSnapshot(
  overrides: Partial<RunStateSnapshot> = {},
): RunStateSnapshot {
  return {
    scopeSnapshot: {},
    iterationScopes: {},
    lastActionPath: null,
    owner: null,
    lastHeartbeatAt: new Date(),
    ...overrides,
  };
}

/**
 * @param runs - the run store's `runs` map: ownership and staleness depend on
 *   the run's status, as in the real store.
 * @param waitLocks - its wait locks, so a waiting run without one is stalled.
 */
export function createInMemoryRunStateStore({
  runs,
  waitLocks,
}: {
  runs: Map<string, LoadedRun>;
  waitLocks: Map<string, LoadedWaitLock>;
}): {
  store: RunStateStore;
  states: Map<string, RunStateSnapshot>;
} {
  const states = new Map<string, RunStateSnapshot>();
  const owned = ({ runId, owner }: { runId: string; owner: string }) => {
    const state = states.get(runId);
    return state?.owner === owner ? state : undefined;
  };

  const store: RunStateStore = {
    async load(runId) {
      const state = states.get(runId);
      return state && { ...state, ...stored({ scopeSnapshot: state.scopeSnapshot, iterationScopes: state.iterationScopes }) };
    },
    async clear(runId) {
      states.delete(runId);
    },
    async claim({ runId, owner, status, staleBefore }) {
      const state = states.get(runId);
      if (!state || runs.get(runId)?.status !== status) return false;
      const cold = state.lastHeartbeatAt < staleBefore;
      if (!cold && (status === "running" || state.owner !== null)) return false;
      states.set(runId, { ...state, owner, lastHeartbeatAt: new Date() });
      return true;
    },
    async renew(input) {
      const state = owned(input);
      if (state) state.lastHeartbeatAt = new Date();
      return state !== undefined;
    },
    async release(input) {
      const state = owned(input);
      if (state) state.owner = null;
    },
    async checkpoint({ scopeSnapshot, iterationScopes, lastActionPath, ...input }) {
      const state = owned(input);
      if (!state) return false;
      Object.assign(state, stored({ scopeSnapshot, iterationScopes }), {
        lastActionPath: lastActionPath ?? state.lastActionPath,
        lastHeartbeatAt: new Date(),
      });
      return true;
    },
    async findStalledRunIds(threshold) {
      return [...runs.values()]
        .filter((run) => {
          const lastSign = states.get(run.id)?.lastHeartbeatAt ?? run.startedAt;
          if (lastSign >= threshold) return false;
          if (run.status === "running") return true;
          return (
            run.status === "waiting" &&
            ![...waitLocks.values()].some((lock) => lock.runId === run.id)
          );
        })
        .map((run) => run.id);
    },
  };

  return { store, states };
}

export function createInMemoryDwellStore(): {
  store: DwellStore;
  dwells: Map<string, LoadedDwell>;
} {
  const dwells = new Map<string, LoadedDwell>();
  let counter = 0;

  const matchesKey = (
    d: LoadedDwell,
    automationId: string,
    triggerId: string,
    contextKey: string | null,
  ) =>
    d.automationId === automationId &&
    d.triggerId === triggerId &&
    d.contextKey === contextKey;

  const store: DwellStore = {
    async arm(input: UpsertDwellInput) {
      // Insert-if-absent: preserve an existing dwell's original fireAt.
      const existing = [...dwells.values()].find((d) =>
        matchesKey(d, input.automationId, input.triggerId, input.contextKey),
      );
      if (
        existing &&
        input.restartBefore &&
        existing.createdAt < input.restartBefore
      ) {
        dwells.delete(existing.id);
      } else if (existing) {
        return { id: existing.id, created: false, fireAt: existing.fireAt };
      }
      const id = `dwell-${++counter}`;
      dwells.set(id, {
        id,
        automationId: input.automationId,
        triggerId: input.triggerId,
        eventId: input.eventId,
        contextKey: input.contextKey,
        armedStatus: input.armedStatus,
        payloadSnapshot: input.payloadSnapshot,
        payloadVersion: input.payloadVersion ?? 1,
        actorSnapshot: input.actorSnapshot,
        fireAt: input.fireAt,
        createdAt: new Date(),
      });
      return { id, created: true, fireAt: input.fireAt };
    },
    async load(id) {
      return dwells.get(id);
    },
    async findByKey(automationId, triggerId, contextKey) {
      return [...dwells.values()].find((d) =>
        matchesKey(d, automationId, triggerId, contextKey),
      );
    },
    async delete(id) {
      // Map.delete returns true only if the key existed — a faithful
      // model of the DB's `DELETE ... RETURNING` atomic claim.
      return dwells.delete(id);
    },
    async findByContextKey(contextKey) {
      return [...dwells.values()].filter((d) => d.contextKey === contextKey);
    },
    async deleteByKey(automationId, triggerId, contextKey) {
      for (const [id, d] of dwells.entries()) {
        if (matchesKey(d, automationId, triggerId, contextKey)) dwells.delete(id);
      }
    },
    async deleteForAutomation(automationId) {
      for (const [id, d] of dwells.entries()) {
        if (d.automationId === automationId) dwells.delete(id);
      }
    },
    async sweepExpired(now) {
      return [...dwells.values()].filter(
        (d) => d.fireAt.getTime() <= now.getTime(),
      );
    },
  };

  return { store, dwells };
}

/**
 * In-memory `WindowStore` mirroring the SQL append-log semantics: each
 * `recordAndCount` appends an occurrence, counts rows for the key within the
 * trailing window (inclusive), and applies the re-fire policy. Faithful to
 * `window-store.ts` so the gate's behavior is testable without a DB.
 */
export function createInMemoryWindowStore(): {
  store: WindowStore;
  events: Array<{
    automationId: string;
    triggerId: string;
    eventId: string;
    contextKey: string | null;
    dispatchKey?: string;
    occurredAt: Date;
  }>;
} {
  const events: Array<{
    automationId: string;
    triggerId: string;
    eventId: string;
    contextKey: string | null;
    dispatchKey?: string;
    occurredAt: Date;
  }> = [];

  const store: WindowStore = {
    async recordAndCount(input: RecordWindowInput) {
      const {
        automationId,
        triggerId,
        eventId,
        contextKey,
        dispatchKey,
        windowMinutes,
        threshold,
        refire,
      } = input;
      const recorded =
        dispatchKey === undefined
          ? undefined
          : events.find(
              (e) =>
                e.automationId === automationId && e.dispatchKey === dispatchKey,
            );
      const occurredAt = recorded?.occurredAt ?? input.occurredAt;
      if (!recorded) {
        events.push({
          automationId,
          triggerId,
          eventId,
          contextKey,
          ...(dispatchKey === undefined ? {} : { dispatchKey }),
          occurredAt,
        });
      }
      const windowStart = occurredAt.getTime() - windowMinutes * 60_000;
      const newCount = events.filter(
        (e) =>
          e.automationId === automationId &&
          e.triggerId === triggerId &&
          e.contextKey === contextKey &&
          e.occurredAt.getTime() >= windowStart &&
          (!recorded || e.occurredAt.getTime() <= occurredAt.getTime()),
      ).length;
      if (refire === "once") return newCount === threshold;
      return newCount >= threshold;
    },
    async sweepExpired(cutoff) {
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i]!.occurredAt.getTime() < cutoff.getTime()) {
          events.splice(i, 1);
        }
      }
    },
    async deleteForAutomation(automationId) {
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i]!.automationId === automationId) events.splice(i, 1);
      }
    },
  };

  return { store, events };
}

/**
 * Minimal in-memory queue manager stub for engine tests. Records enqueued
 * jobs so a test can fire them synchronously to simulate the delay
 * scheduler.
 */
export interface FakeQueueManager {
  manager: DispatchDeps["queueManager"];
  jobs: Array<{
    queue: string;
    data: unknown;
    startDelay?: number;
    jobId?: string;
  }>;
  fireAll: () => Promise<void>;
}

function createFakeQueueManager(opts?: {
  onJob?: (queue: string, data: unknown) => Promise<void> | void;
}): FakeQueueManager {
  const jobs: FakeQueueManager["jobs"] = [];
  const consumers = new Map<
    string,
    (job: { id: string; data: unknown; timestamp: Date; attempts?: number }) => Promise<void>
  >();

  const queueFor = <T>(name: string) => ({
    async enqueue({
      data,
      options,
    }: {
      data: T;
      options?: { startDelay?: number; jobId?: string; priority?: number };
    }) {
      jobs.push({
        queue: name,
        data,
        startDelay: options?.startDelay,
        jobId: options?.jobId,
      });
      await opts?.onJob?.(name, data);
      return options?.jobId ?? `job-${jobs.length}`;
    },
    async consume({
      consumer,
    }: {
      consumer: (job: {
        id: string;
        data: unknown;
        timestamp: Date;
        attempts?: number;
      }) => Promise<void>;
    }) {
      consumers.set(name, consumer);
    },
    async scheduleRecurring() {
      return "test-recurring";
    },
    async cancelRecurring() {},
    async listRecurringJobs() {
      return [];
    },
    async getRecurringJobDetails() {
      return;
    },
    async getInFlightCount() {
      return 0;
    },
    async testConnection() {
      return { ok: true, message: "ready" };
    },
    async stop() {},
    async getStats() {
      return {
        pending: 0,
        processing: 0,
        completed: 0,
        failed: 0,
        consumerGroups: 0,
        scope: "instance" as const,
      };
    },
    async listJobs() {
      return { items: [], total: 0, cursor: null };
    },
  });

  const manager = {
    getQueue: queueFor,
    getActivePlugin: () => "memory",
    getActiveConfig: () => ({}),
    getConfigView: async () => ({ config: {}, storedSecretFields: [] }),
    setActiveBackend: async () => ({
      previousPlugin: "memory",
      newPlugin: "memory",
      migratedJobs: 0,
    }),
    getAggregatedStats: async () => ({
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      consumerGroups: 0,
      scope: "instance" as const,
    }),
    labelJobs: () => {},
    listJobs: async () => ({ items: [], total: 0, cursor: null }),
    listAllRecurringJobs: async () => [],
    startPolling: () => {},
    shutdown: async () => {},
  } as unknown as DispatchDeps["queueManager"];

  return {
    manager,
    jobs,
    async fireAll() {
      for (const job of jobs.splice(0)) {
        const consumer = consumers.get(job.queue);
        if (!consumer) continue;
        await consumer({
          id: job.jobId ?? "job",
          data: job.data,
          timestamp: new Date(),
        });
      }
    },
  };
}

/**
 * Compose a complete `DispatchDeps` for tests. Callers can pre-populate
 * the action / artifact-type / trigger registries before invoking the
 * engine.
 */
export function makeDispatchDeps(opts?: {
  actions?: ActionRegistry;
  artifactTypes?: ArtifactTypeRegistry;
  triggers?: TriggerRegistry;
  /** Optional health-check client for sensing-layer enrichment tests. */
  healthStateProvider?: DispatchDeps["healthStateProvider"];
  /**
   * Optional kind-agnostic entity resolver for reactive `wait_until` wake
   * re-eval tests (resolves `state.<kind>.<id>` for non-health entity kinds).
   */
  entityResolverFor?: DispatchDeps["entityResolverFor"];
  /**
   * Wire a faithful in-memory serializing lock for the concurrency-mode
   * check-then-create (models the real transaction-scoped advisory lock:
   * keyed, blocks until granted). Off by default so the natural
   * check-then-create race is observable in tests that don't opt in.
   */
  withConcurrencyLock?: boolean;
}): {
  deps: DispatchDeps;
  runs: ReturnType<typeof createInMemoryRunStore>;
  artifacts: ReturnType<typeof createInMemoryArtifactStore>;
  state: ReturnType<typeof createInMemoryRunStateStore>;
  dwells: ReturnType<typeof createInMemoryDwellStore>;
  windows: ReturnType<typeof createInMemoryWindowStore>;
  queue: FakeQueueManager;
} {
  // `cancelActiveRuns` clears the cancelled runs' run-state rows too (the
  // real store deletes wait locks + run-state in one op). The run-state map
  // doesn't exist yet, so let the cancel hook reach it lazily via a holder.
  const stateHolder: {
    store?: ReturnType<typeof createInMemoryRunStateStore>;
  } = {};
  const dwells = createInMemoryDwellStore();
  const runs = createInMemoryRunStore({
    onCreate: ({ runId, owner, scopeSnapshot }) =>
      stateHolder.store?.states.set(
        runId,
        runStateSnapshot({ owner, scopeSnapshot: stored(scopeSnapshot) }),
      ),
    takeDwell: (dwellId) => dwells.dwells.delete(dwellId),
    onCancel: (ids) => {
      for (const id of ids) stateHolder.store?.states.delete(id);
    },
  });
  const artifacts = createInMemoryArtifactStore();
  const state = createInMemoryRunStateStore(runs);
  stateHolder.store = state;
  const windows = createInMemoryWindowStore();
  const queue = createFakeQueueManager();
  const noopLogger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  } as unknown as DispatchDeps["logger"];
  const deps: DispatchDeps = {
    logger: noopLogger,
    filters: createDefaultFilterRegistry(),
    registries: {
      triggers: opts?.triggers ?? createTriggerRegistry(),
      actions: opts?.actions ?? createActionRegistry(),
      artifactTypes: opts?.artifactTypes ?? defaultTestArtifactTypes(),
    },
    runStore: runs.store,
    artifactStore: artifacts.store,
    runStateStore: state.store,
    dwellStore: dwells.store,
    windowStore: windows.store,
    queueManager: queue.manager,
    healthStateProvider: opts?.healthStateProvider,
    entityResolverFor: opts?.entityResolverFor,
    entityReadRequirements: () => [],
    resolveRunAsAccess: async (id) => fakeRunAsAccess({ id }),
    getService: async () => {
      throw new Error("getService not stubbed for this test");
    },
    rpcClientForApplication: async () =>
      ({ forPlugin: () => ({}) as never }) satisfies RpcClient,
  };
  if (opts?.withConcurrencyLock) {
    // A faithful keyed async mutex: a second caller for the same key awaits
    // the first's completion, exactly like pg_advisory_xact_lock blocking
    // until COMMIT. Distinct keys never contend.
    const chains = new Map<string, Promise<unknown>>();
    deps.withConcurrencyLock = <T>(key: string, fn: () => Promise<T>) => {
      const prior = chains.get(key) ?? Promise.resolve();
      const next = prior.then(() => fn());
      // Keep the chain alive even if fn rejects, so the lock still releases
      // (catch swallows both outcomes into a settled void promise).
      chains.set(
        key,
        next.then(
          () => {},
          () => {},
        ),
      );
      return next;
    };
  }
  return { deps, runs, artifacts, state, dwells, windows, queue };
}

// ─── Shared fixtures ────────────────────────────────────────────────────

/**
 * The artifact-type registry tests get by default: the recording action's
 * `test.recorded` type is registered, so a producing test action passes the
 * engine's produced-artifact validation (an unregistered type fails the step).
 */
function defaultTestArtifactTypes(): ArtifactTypeRegistry {
  const registry = createArtifactTypeRegistry();
  registry.register(recordedArtifactType, testPlugin);
  return registry;
}

export const testPlugin = testPluginMetadata({ pluginId: "test" });

/**
 * A no-op action that just records its config and returns success.
 *
 * By default this is a NON-producing action (no `produces`), so it can be
 * used freely as a "did it run" probe without an action `id`. Pass
 * `{ produces: true }` to make it emit a `recorded` artifact — producers
 * MUST be given an `id` in the automation so the artifact is referenceable
 * as `artifacts.<id>.recorded.*`.
 */
/** The artifact type the recording action produces (`test.recorded`). */
export const recordedArtifactType = defineArtifactType({
  id: "recorded",
  label: "Recorded",
  schema: z.object({ recorded: z.string() }),
});

export function makeRecordingAction(opts?: { produces?: boolean }): {
  definition: DefinedActionOf<{ value: string }, { recorded: string }>;
  calls: Array<{ value: string; consumedArtifacts: Record<string, unknown> }>;
} {
  const calls: Array<{
    value: string;
    consumedArtifacts: Record<string, unknown>;
  }> = [];
  const produces = opts?.produces ?? false;
  return {
    definition: defineAction({ category: "Test",
      id: "record",
      label: "Record",
      config: new Versioned({
        version: 1,
        schema: z.object({ value: z.string().max(1000).describe("Value") }),
      }),
      // Local artifact id — the registry qualifies it to `test.recorded`
      // (pluginId `test`).
      produces: produces ? recordedArtifactType : undefined,
      execute: async (ctx) => {
        calls.push({
          value: ctx.config.value,
          consumedArtifacts: ctx.consumedArtifacts,
        });
        return {
          ok: true,
          artifact: { recorded: ctx.config.value },
        };
      },
    }),
    calls,
  };
}

/**
 * A failing action — always returns success: false.
 */
export function makeFailingAction(): DefinedActionOf<{ reason: string }, never> {
  return defineAction({ category: "Test",
    id: "fail",
    label: "Fail",
    config: new Versioned({
      version: 1,
      schema: z.object({ reason: z.string().max(1000).describe("Reason") }),
    }),
    execute: async (ctx) => ({
      ok: false,
      error: ctx.config.reason,
    }),
  });
}
