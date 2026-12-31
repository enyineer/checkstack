/**
 * Collects the "stop the recorder and write the buffered counters" steps and
 * runs them exactly once, newest first. Wired to BOTH the platform shutdown
 * hook and the plugin cleanup handler: whichever fires first does the work, the
 * second is a no-op.
 */
export function createStopAndFlush(): {
  add: (step: () => Promise<void>) => void;
  run: () => Promise<void>;
} {
  const steps: Array<() => Promise<void>> = [];
  return {
    add: (step) => {
      steps.push(step);
    },
    run: async () => {
      for (const step of steps.splice(0).toReversed()) await step();
    },
  };
}
