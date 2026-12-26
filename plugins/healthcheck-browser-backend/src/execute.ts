import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import {
  type FinalEvent,
  type StepResult,
  type WorkerJob,
  type WorkerOptionsInput,
  workerOptionsSchema,
} from "./protocol";
import type { AttemptOutcome, AttemptRunner } from "./sandbox-runner";
import type { Semaphore } from "./semaphore";

/**
 * One browser run end to end: wait for a slot on this node, run the flow in the
 * sandbox, and (when asked) run it once more in a fresh browser if it failed.
 *
 * A retry restarts the WHOLE flow in a new browser (fresh context, no cookies,
 * no half-filled form), so a run that only passes on its second try is
 * reported as healthy with `retriesUsed: 1`. Failures the user caused through
 * configuration, a node that cannot run browsers at all and a cancelled run are
 * never retried.
 */

/** The node cannot run a browser right now (reported through readiness too). */
export class BrowserUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrowserUnavailableError";
  }
}

export interface BrowserRunRequest {
  steps: BrowserStep[];
  /** Secret NAME to value, for `${{ env.NAME }}`. */
  secrets: Record<string, string>;
  /** Stop after this step and take an element snapshot (editor picker). */
  upToStep?: string;
  snapshot?: boolean;
}

export interface BrowserRunOutcome {
  /** The report of the attempt that counts (the retry, when there was one). */
  final: FinalEvent;
  /** 0, or 1 when the flow was run a second time. */
  retriesUsed: number;
  /** What the first attempt failed with, when it was retried. */
  firstFailure?: { stepId?: string; failureClass?: string; message?: string };
  /** Time spent waiting for a free browser slot on this node. */
  queuedMs: number;
  durationMs: number;
}

/** Margin left inside the check timeout for teardown and reporting. */
const TIMEOUT_MARGIN_MS = 1500;
/** The longest a run waits for a free slot. */
const MAX_QUEUE_WAIT_MS = 30_000;
/** A retry needs at least this much budget left. */
const MIN_RETRY_BUDGET_MS = 8000;

/** Failure messages that start like this are the user's configuration, not flakiness. */
function isConfigurationFailure({ message }: { message: string | undefined }): boolean {
  return message?.startsWith("Configuration:") === true;
}

/** The report for a worker that died before it could write one. */
export function finalFromDeath({
  outcome,
  steps,
}: {
  outcome: Extract<AttemptOutcome, { kind: "died" }>;
  steps: readonly BrowserStep[];
}): FinalEvent {
  const completed = outcome.completedSteps;
  const done = new Set(completed.map((step) => step.id));
  const running = outcome.lastStepId
    ? steps.find((step) => step.id === outcome.lastStepId)
    : undefined;
  const results: StepResult[] = [...completed];
  if (running && !done.has(running.id)) {
    results.push({
      id: running.id,
      type: running.type,
      status: "failed",
      durationMs: 0,
      attempts: 1,
      failureClass: outcome.reason === "timeout" && running.type === "goto" ? "navigation_timeout" : "transport",
      message: outcome.message,
    });
    done.add(running.id);
  }
  for (const step of steps) {
    if (!done.has(step.id)) {
      results.push({
        id: step.id,
        type: step.type,
        status: "skipped",
        durationMs: 0,
        attempts: 1,
      });
    }
  }
  return {
    t: "final",
    passed: false,
    steps: results,
    screenshots: [],
    ...(running ? { failedStepId: running.id } : {}),
    failureClass:
      outcome.reason === "timeout" && running?.type === "goto"
        ? "navigation_timeout"
        : "transport",
    transportFailure: true,
    message: outcome.message,
    locatorFallbacksUsed: 0,
    consoleErrors: 0,
    failedRequests: 0,
    blockedRequests: 0,
    vitals: {},
  };
}

function toFinal({
  outcome,
  steps,
}: {
  outcome: AttemptOutcome;
  steps: readonly BrowserStep[];
}): FinalEvent {
  if (outcome.kind === "final") return outcome.final;
  if (outcome.kind === "died") return finalFromDeath({ outcome, steps });
  throw new BrowserUnavailableError(outcome.message);
}

export async function executeBrowserRun({
  request,
  timeoutMs,
  options,
  executablePath,
  caCertificates,
  createRunner,
  semaphore,
  retryOnFailure,
  signal,
}: {
  request: BrowserRunRequest;
  /** The check's own timeout; the run keeps a margin inside it. */
  timeoutMs: number;
  options: Omit<WorkerOptionsInput, "budgetMs" | "upToStep" | "snapshot">;
  executablePath: string;
  caCertificates: readonly string[];
  createRunner: () => AttemptRunner;
  semaphore: Semaphore;
  retryOnFailure: boolean;
  signal?: AbortSignal;
}): Promise<BrowserRunOutcome> {
  const started = performance.now();
  const totalBudgetMs = Math.max(2000, timeoutMs - TIMEOUT_MARGIN_MS);
  const remaining = () => totalBudgetMs - (performance.now() - started);

  const slot = await semaphore.acquire({
    maxWaitMs: Math.min(MAX_QUEUE_WAIT_MS, Math.floor(totalBudgetMs / 3)),
    signal,
  });
  try {
    const runner = createRunner();
    const attempt = async (): Promise<AttemptOutcome> => {
      const budgetMs = Math.max(1000, Math.floor(remaining()));
      const job: WorkerJob = {
        executablePath,
        caCertificates: [...caCertificates],
        steps: request.steps,
        secrets: request.secrets,
        options: workerOptionsSchema.parse({
          ...options,
          budgetMs,
          ...(request.upToStep === undefined ? {} : { upToStep: request.upToStep }),
          snapshot: request.snapshot === true,
        }),
      };
      return runner.run({ job, budgetMs, signal });
    };

    const first = await attempt();
    const firstFinal = toFinal({ outcome: first, steps: request.steps });
    const canRetry =
      retryOnFailure &&
      !firstFinal.passed &&
      request.snapshot !== true &&
      request.upToStep === undefined &&
      !(first.kind === "died" && first.reason === "aborted") &&
      !isConfigurationFailure({ message: firstFinal.message }) &&
      remaining() >= MIN_RETRY_BUDGET_MS &&
      signal?.aborted !== true;
    if (!canRetry) {
      return {
        final: firstFinal,
        retriesUsed: 0,
        queuedMs: slot.waitedMs,
        durationMs: Math.round(performance.now() - started),
      };
    }

    const second = await attempt();
    const secondFinal = toFinal({ outcome: second, steps: request.steps });
    return {
      final: secondFinal,
      retriesUsed: 1,
      firstFailure: {
        ...(firstFinal.failedStepId === undefined ? {} : { stepId: firstFinal.failedStepId }),
        ...(firstFinal.failureClass === undefined ? {} : { failureClass: firstFinal.failureClass }),
        ...(firstFinal.message === undefined ? {} : { message: firstFinal.message }),
      },
      queuedMs: slot.waitedMs,
      durationMs: Math.round(performance.now() - started),
    };
  } finally {
    slot.release();
  }
}
