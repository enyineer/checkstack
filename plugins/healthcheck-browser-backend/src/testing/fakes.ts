import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import type { FinalEvent, WorkerJob } from "../protocol";
import type { AttemptInput, AttemptOutcome, AttemptRunner } from "../sandbox-runner";

/** A passing report for the given steps. */
export function passingFinal({ steps }: { steps: readonly BrowserStep[] }): FinalEvent {
  return {
    t: "final",
    passed: true,
    steps: steps.map((step) => ({
      id: step.id,
      type: step.type,
      status: "passed" as const,
      durationMs: 5,
      attempts: 1,
    })),
    screenshots: [],
    transportFailure: false,
    locatorFallbacksUsed: 0,
    consoleErrors: 0,
    failedRequests: 0,
    blockedRequests: 0,
    vitals: {},
  };
}

/** A failing report that stopped at `failedId`. */
export function failingFinal({
  steps,
  failedId,
  failureClass = "assertion",
  transportFailure = false,
  message = "it failed",
}: {
  steps: readonly BrowserStep[];
  failedId: string;
  failureClass?: FinalEvent["failureClass"];
  transportFailure?: boolean;
  message?: string;
}): FinalEvent {
  const base = passingFinal({ steps });
  let seen = false;
  return {
    ...base,
    passed: false,
    failedStepId: failedId,
    failureClass,
    transportFailure,
    message,
    steps: base.steps.map((step) => {
      if (step.id === failedId) {
        seen = true;
        return { ...step, status: "failed" as const, failureClass, message };
      }
      return seen ? { ...step, status: "skipped" as const } : step;
    }),
  };
}

/** A runner that answers each attempt from a script and records the jobs. */
export function scriptedRunner({
  outcomes,
}: {
  outcomes: Array<AttemptOutcome | ((input: AttemptInput) => AttemptOutcome | Promise<AttemptOutcome>)>;
}): AttemptRunner & { jobs: WorkerJob[] } {
  const jobs: WorkerJob[] = [];
  let index = 0;
  return {
    jobs,
    async run(input) {
      jobs.push(input.job);
      const next = outcomes[Math.min(index, outcomes.length - 1)]!;
      index += 1;
      return typeof next === "function" ? next(input) : next;
    },
  };
}
