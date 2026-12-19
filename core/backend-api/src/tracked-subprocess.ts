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
  kill: () => void;
  exited: Promise<unknown>;
}

const tracked = new Set<KillableSubprocess>();
let exitHookInstalled = false;

/** Kills every tracked child that is still running. Returns how many. */
export function killTrackedSubprocesses(): number {
  const running = [...tracked];
  tracked.clear();
  let killed = 0;
  for (const proc of running) {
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
  return tracked.size;
}

/**
 * Registers a freshly spawned child so it is killed if this process exits
 * before the child does. Returns the same process, so it wraps a spawn call:
 * `const proc = trackSubprocess(spawn({ ... }))`.
 */
export function trackSubprocess<T extends KillableSubprocess>(proc: T): T {
  tracked.add(proc);
  const forget = () => void tracked.delete(proc);
  proc.exited.then(forget, forget);
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.once("exit", () => {
      killTrackedSubprocesses();
    });
  }
  return proc;
}
