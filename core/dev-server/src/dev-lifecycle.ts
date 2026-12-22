/**
 * Backend child-process lifecycle (spawn → restart-on-watch →
 * graceful-shutdown), extracted behind injectable seams so we can drive
 * it from unit tests without launching real processes.
 *
 * Three injectable adapters:
 *
 *   - `spawner`: `spawn` the child and return a handle exposing `kill`
 *     + an `onExit` hook. Real impl wraps `node:child_process.spawn`;
 *     test impls use `EventEmitter`-backed fakes.
 *   - `setHardKillTimer` / `clearHardKillTimer`: scheduling for the
 *     SIGTERM-→-SIGKILL escalation.
 *   - `onLog`: where to send human-readable status lines. Tests collect
 *     them into an array; real impl uses `console.log`.
 *
 * The lifecycle's *behavior* is fully captured by these primitives:
 * tests that drive them confirm the same code paths the real runtime
 * exercises.
 */

export interface ChildHandle {
  kill(signal: NodeJS.Signals): void;
  onExit(handler: (code: number | null, signal: NodeJS.Signals | null) => void): void;
}

export interface Spawner {
  spawn(input: {
    command: string;
    args: string[];
    env: Record<string, string | undefined>;
  }): ChildHandle;
}

export interface LifecycleHooks {
  /**
   * The child exited on its own (not as part of a restart or a shutdown): a
   * syntax error, a failed boot, a crash. `restart()` starts it again.
   */
  onNaturalExit: (code: number | null) => void;
  /** A child was started (the first one, or after a restart or a crash). */
  onSpawn?: () => void;
}

export interface BackendLifecycleOptions {
  spawnArgs: { command: string; args: string[]; env: Record<string, string | undefined> };
  spawner: Spawner;
  hooks: LifecycleHooks;
  /** Inject log sink. Defaults to `console.log`. */
  onLog?: (line: string) => void;
  /** Schedule a SIGKILL fallback if SIGTERM doesn't bring the child down. */
  setHardKillTimer?: (fn: () => void, ms: number) => unknown;
  clearHardKillTimer?: (handle: unknown) => void;
  hardKillDelayMs?: number;
}

export interface BackendLifecycle {
  /** Start the child for the first time. */
  start: () => void;
  /**
   * The plugin changed: replace the running child (SIGTERM, then respawn), or
   * start a new one when the last one stopped with an error. Saving twice
   * during a restart is one restart.
   */
  restart: () => void;
  /** Forward a shutdown signal to the child. Marks the lifecycle as done. */
  shutdown: (signal: NodeJS.Signals) => void;
}

export function createBackendLifecycle({
  spawnArgs,
  spawner,
  hooks,
  onLog = (line) => console.log(line),
  setHardKillTimer = (fn, ms) => setTimeout(fn, ms),
  clearHardKillTimer = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  hardKillDelayMs = 5000,
}: BackendLifecycleOptions): BackendLifecycle {
  let child: ChildHandle | undefined;
  let started = false;
  let restarting = false;
  let shuttingDown = false;
  let hardKillHandle: unknown;

  const spawnChild = () => {
    onLog(`▶ Starting backend (${spawnArgs.command} ${spawnArgs.args.join(" ")})`);
    child = spawner.spawn(spawnArgs);
    hooks.onSpawn?.();
    child.onExit((code, signal) => {
      child = undefined;
      // The hard-kill timer is no longer relevant once the child is
      // gone — drop it before we possibly schedule another one.
      if (hardKillHandle !== undefined) {
        clearHardKillTimer(hardKillHandle);
        hardKillHandle = undefined;
      }
      if (shuttingDown) return;
      if (restarting) {
        restarting = false;
        spawnChild();
        return;
      }
      onLog(
        `Backend exited (code=${code ?? "null"}, signal=${signal ?? "none"})`,
      );
      hooks.onNaturalExit(code);
    });
  };

  const start = () => {
    if (started) return;
    started = true;
    spawnChild();
  };

  const restart = () => {
    if (!started || restarting || shuttingDown) return;
    if (!child) {
      onLog("♻ Plugin source changed — starting the backend again...");
      spawnChild();
      return;
    }
    restarting = true;
    onLog("♻ Plugin source changed — restarting backend...");
    child.kill("SIGTERM");
    // Hard-kill fallback: if SIGTERM doesn't bring the child down in
    // `hardKillDelayMs`, escalate. Otherwise the dev loop hangs forever
    // when a plugin's cleanup handler is buggy.
    hardKillHandle = setHardKillTimer(() => {
      if (child && restarting) {
        child.kill("SIGKILL");
      }
    }, hardKillDelayMs);
  };

  const shutdown = (signal: NodeJS.Signals) => {
    shuttingDown = true;
    if (child) child.kill(signal);
  };

  return { start, restart, shutdown };
}

/**
 * Real `node:child_process.spawn`-backed Spawner. Production code uses
 * this; tests inject a fake.
 */
export function nodeSpawner({
  spawnFn,
}: {
  spawnFn: typeof import("node:child_process").spawn;
}): Spawner {
  return {
    spawn({ command, args, env }) {
      const proc = spawnFn(command, args, {
        env: env as NodeJS.ProcessEnv,
        stdio: "inherit",
      });
      return {
        kill(signal) {
          proc.kill(signal);
        },
        onExit(handler) {
          proc.on("exit", handler);
        },
      };
    },
  };
}
