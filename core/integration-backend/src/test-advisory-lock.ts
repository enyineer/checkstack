import type { AdvisoryLockService } from "@checkstack/backend-api";

/** For tests: `withXactLock` that lets one holder per key in at a time. */
export function createTestAdvisoryLock(): Pick<AdvisoryLockService, "withXactLock"> {
  const tails = new Map<string, Promise<unknown>>();
  return {
    withXactLock({ key, fn }) {
      const run = (tails.get(key) ?? Promise.resolve()).then(fn, fn);
      tails.set(key, run);
      return run;
    },
  };
}
