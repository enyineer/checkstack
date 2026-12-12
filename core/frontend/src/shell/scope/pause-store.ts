/**
 * Bridge between the global scope's pause (inside the router) and the
 * signal auto-invalidator (mounted above the router). Browser-local UI state:
 * one per page, never a source of truth for data.
 */
type Listener = (paused: boolean) => void;

export interface PauseStore {
  isPaused: () => boolean;
  setPaused: (paused: boolean) => void;
  subscribe: (listener: Listener) => () => void;
}

export function createPauseStore(): PauseStore {
  let paused = false;
  const listeners = new Set<Listener>();
  return {
    isPaused: () => paused,
    setPaused: (next) => {
      if (next === paused) return;
      paused = next;
      for (const listener of listeners) listener(paused);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The shell's pause store. */
export const scopePauseStore = createPauseStore();

/**
 * Holds jobs while paused and releases them (deduplicated by key, last job
 * wins) on resume. Used to buffer signal-driven cache invalidations so a
 * paused page does not change under the user.
 */
export interface PauseBuffer<TJob> {
  /** Run `job` now, or hold it while paused. */
  submit: (job: TJob) => void;
  /** Release every held job (call on resume). */
  flush: () => void;
  /** Jobs currently held. */
  size: () => number;
}

export function createPauseBuffer<TJob>({
  isPaused,
  run,
  keyOf,
}: {
  isPaused: () => boolean;
  run: (job: TJob) => void;
  keyOf: (job: TJob) => string;
}): PauseBuffer<TJob> {
  const held = new Map<string, TJob>();
  return {
    submit: (job) => {
      if (isPaused()) held.set(keyOf(job), job);
      else run(job);
    },
    flush: () => {
      const jobs = [...held.values()];
      held.clear();
      for (const job of jobs) run(job);
    },
    size: () => held.size,
  };
}
