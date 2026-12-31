import { sharedState } from "@checkstack/common";
import type { Subprocess } from "bun";

/**
 * Registry of the child processes this backend spawned (script sandboxes,
 * package installs). A child is NOT killed automatically when its parent exits,
 * so a backend that stops while a script is running would leave it running as
 * an orphan. Spawn sites register the child with {@link trackSubprocess}; the
 * registry kills any still-running child when the process exits (graceful
 * shutdown or the forced exit after its time budget).
 */

/** The slice of a spawned process the registry needs. */
export interface KillableSubprocess {
  pid?: number;
  kill: () => void;
  exited: Promise<unknown>;
}

/**
 * SIGKILL the whole process group a child leads. A child spawned with
 * `detached: true` leads its own group, so this reaches everything it started;
 * for any other child there is no such group and nothing happens.
 */
export function killProcessGroup({ pid }: { pid: number | undefined }): void {
  if (pid === undefined || pid <= 0) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Not a group leader, or the group is already gone.
  }
}

/** Kill a detached child and everything it started. Safe after it exited. */
export function killDetachedChild({ proc }: { proc: Subprocess | undefined }): void {
  if (proc === undefined) return;
  killProcessGroup({ pid: proc.pid });
  try {
    proc.kill("SIGKILL");
  } catch {
    // Already exited.
  }
}

/** One list for every copy of this package, so shutdown kills them all. */
const state = sharedState({
  key: "backend-api.trackedSubprocesses",
  create: () => ({
    tracked: new Set<KillableSubprocess>(),
    exitHookInstalled: false,
  }),
});

/** Kills every tracked child that is still running. Returns how many. */
export function killTrackedSubprocesses(): number {
  const running = [...state.tracked];
  state.tracked.clear();
  let killed = 0;
  for (const proc of running) {
    killProcessGroup({ pid: proc.pid });
    try {
      proc.kill();
      killed += 1;
    } catch {
      // Already gone.
    }
  }
  return killed;
}

/** How many tracked children are currently running (tests and logs). */
export function trackedSubprocessCount(): number {
  return state.tracked.size;
}

/**
 * Registers a freshly spawned child so it is killed if this process exits
 * before the child does. Returns the same process, so it wraps a spawn call:
 * `const proc = trackSubprocess(spawn({ ... }))`.
 */
export function trackSubprocess<T extends KillableSubprocess>(proc: T): T {
  state.tracked.add(proc);
  const forget = () => void state.tracked.delete(proc);
  proc.exited.then(forget, forget);
  if (!state.exitHookInstalled) {
    state.exitHookInstalled = true;
    process.once("exit", () => {
      killTrackedSubprocesses();
    });
  }
  return proc;
}
