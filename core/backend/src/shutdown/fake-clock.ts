import type { ShutdownClock } from "./run-with-timeout";

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** Deterministic clock for tests: time only moves when `advance` is called. */
export function createFakeClock(): ShutdownClock & {
  advance: (ms: number) => Promise<void>;
} {
  let current = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();

  return {
    now: () => current,
    setTimer: (callback, ms) => {
      const id = nextId++;
      timers.set(id, { at: current + ms, callback });
      return id;
    },
    clearTimer: (handle) => {
      timers.delete(handle as number);
    },
    advance: async (ms) => {
      await flushMicrotasks();
      const target = current + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .toSorted((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        current = Math.max(current, due[1].at);
        due[1].callback();
        // Let promise continuations scheduled by the callback run.
        await flushMicrotasks();
      }
      current = target;
      await flushMicrotasks();
    },
  };
}
