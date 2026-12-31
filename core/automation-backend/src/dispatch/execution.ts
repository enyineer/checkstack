/**
 * One execution (walk) of a run: who owns it, how long, and how it stops.
 *
 * State and scale: ownership is the `owner` lease on `automation_run_state`,
 * so every pod agrees on it. The {@link RunExecution} object is bookkeeping of
 * the one execution this process performs and is never read by anything else.
 */
import { extractErrorMessage } from "@checkstack/common";
import type { TemplateContext } from "@checkstack/template-engine";
import {
  formatActionPath,
  type ActionPath,
  type DispatchContext,
  type DispatchDeps,
  type RunExecution,
} from "./types";
import type { RunStateSnapshot } from "./run-state-store";

/** How often an execution renews its lease, well below `RUN_STALE_AFTER_MS`. */
const HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * The run was canceled or taken over by another execution. Not a failure of a
 * step: it passes through every container and ends the walk without writing.
 */
export class RunHaltedError extends Error {
  constructor({ runId }: { runId: string }) {
    super("This run is not executed here anymore", { cause: { runId } });
    this.name = "RunHaltedError";
  }
}

export function newExecution({
  rootScope,
  iterationScopes,
  retryPath,
}: {
  rootScope: Record<string, unknown>;
  iterationScopes?: Record<string, Record<string, unknown>>;
  retryPath?: string;
}): RunExecution {
  return {
    owner: crypto.randomUUID(),
    halted: false,
    rootScope,
    iterationScopes: { ...iterationScopes },
    retryPath,
  };
}

/** Throws {@link RunHaltedError} unless this execution still owns the run. */
export async function assertOwned(ctx: DispatchContext): Promise<void> {
  const { execution } = ctx;
  const { runId } = ctx.run;
  if (
    !execution.halted &&
    (await ctx.deps.runStateStore.renew({ runId, owner: execution.owner }))
  ) {
    return;
  }
  execution.halted = true;
  throw new RunHaltedError({ runId });
}

/**
 * Persist the scopes and a heartbeat. Without `lastDonePath` the stored path
 * stays.
 */
export async function checkpoint(
  ctx: DispatchContext,
  lastDonePath?: ActionPath,
): Promise<void> {
  const { execution } = ctx;
  const { runId } = ctx.run;
  const stored = await ctx.deps.runStateStore.checkpoint({
    runId,
    owner: execution.owner,
    scopeSnapshot: execution.rootScope,
    iterationScopes: execution.iterationScopes,
    lastActionPath: lastDonePath && formatActionPath(lastDonePath),
  });
  if (stored) return;
  execution.halted = true;
  throw new RunHaltedError({ runId });
}

/**
 * Renew the lease while `run` works, so one long step does not make the run
 * look dead.
 */
export async function withHeartbeat<T>({
  ctx,
  run,
  intervalMs = HEARTBEAT_INTERVAL_MS,
}: {
  ctx: DispatchContext;
  run: () => Promise<T>;
  intervalMs?: number;
}): Promise<T> {
  const { deps, execution } = ctx;
  const { runId } = ctx.run;
  const timer = setInterval(() => {
    deps.runStateStore
      .renew({ runId, owner: execution.owner })
      .then((owned) => {
        if (!owned) execution.halted = true;
      })
      .catch((error) => {
        deps.logger.warn(
          `Run ${runId}: heartbeat failed: ${extractErrorMessage(error)}`,
        );
      });
  }, intervalMs);
  timer.unref?.();
  try {
    return await run();
  } finally {
    clearInterval(timer);
  }
}

/** The key of a `repeat` iteration's scope: the path of its step list. */
export function iterationKey(sequencePath: ActionPath): string {
  return formatActionPath(sequencePath);
}

/**
 * The stored scope a step at `actionPath` runs in: the innermost `repeat`
 * iteration around it, else the run's own scope.
 */
export function storedScopeAt({
  state,
  actionPath,
}: {
  state: Pick<RunStateSnapshot, "scopeSnapshot" | "iterationScopes">;
  actionPath: string;
}): Record<string, unknown> {
  const [innermost] = Object.keys(state.iterationScopes)
    .filter((key) => actionPath.startsWith(`${key}[`))
    .toSorted((a, b) => b.length - a.length);
  return {
    ...(innermost === undefined
      ? state.scopeSnapshot
      : state.iterationScopes[innermost]),
  };
}

export function templateContext(ctx: DispatchContext): TemplateContext {
  return ctx.scope as TemplateContext;
}

/**
 * End a run for good: its status (never over one that has ended already), then
 * everything it could continue from. Only for the execution that owns the run,
 * or for a run nobody can execute.
 */
export async function endRun({
  deps,
  runId,
  status,
  errorMessage,
}: {
  deps: DispatchDeps;
  runId: string;
  status: "success" | "failed";
  errorMessage?: string;
}): Promise<void> {
  await deps.runStore.updateRunStatus(runId, status, errorMessage);
  await dropWaitLocks({ deps, runId });
  await deps.runStateStore.clear(runId);
}

export async function dropWaitLocks({
  deps,
  runId,
}: {
  deps: DispatchDeps;
  runId: string;
}): Promise<void> {
  for (const lock of await deps.runStore.findWaitLocksByRun(runId)) {
    await deps.runStore.deleteWaitLock(lock.id);
  }
}
