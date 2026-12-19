import { realpathSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  resolveDefaultSandboxProfile,
  runSandboxedProcess,
  type SandboxedProcessResult,
} from "@checkstack/backend-api/sandbox";
import type { SandboxPolicyInput } from "@checkstack/common";
import {
  parseWorkerLine,
  type FinalEvent,
  type StepResult,
  type WorkerEvent,
  type WorkerJob,
} from "./protocol";

/**
 * Runs ONE attempt of a browser flow in the script sandbox and turns what the
 * worker said into an outcome.
 *
 * The worker (Playwright + Chromium) runs inside the SAME kernel-level sandbox
 * as user scripts: a fresh network namespace whose egress is filtered by
 * nftables (the check's blocked ranges plus the always-blocked metadata and
 * link-local addresses), a read-only root, rlimits, and a private scratch
 * directory that is removed afterwards. Because the filter sits at the kernel,
 * it covers everything the page does: redirects, sub-resources, WebSockets,
 * WebRTC and DNS alike.
 */

/** Everything the host learned from one attempt. */
export type AttemptOutcome =
  | { kind: "final"; final: FinalEvent; durationMs: number; stderr: string }
  | { kind: "unavailable"; message: string }
  | {
      kind: "died";
      reason: "timeout" | "aborted" | "crashed" | "output_exceeded";
      message: string;
      /** The step that was running when the worker died. */
      lastStepId?: string;
      lastStepType?: string;
      completedSteps: StepResult[];
      durationMs: number;
      stderr: string;
    };

export interface AttemptInput {
  job: WorkerJob;
  /** Wall-clock budget of this attempt. */
  budgetMs: number;
  signal?: AbortSignal;
}

/** One attempt of a flow. Injectable, so the rest is testable without a browser. */
export interface AttemptRunner {
  run(input: AttemptInput): Promise<AttemptOutcome>;
}

/** Where the worker's entry file lives. */
export const WORKER_ENTRY = path.join(import.meta.dir, "worker", "main.ts");

/**
 * The sandbox policy of a browser run. Not the global SCRIPT policy: that one
 * denies egress by default, while a browser check must reach its target. The
 * network is open except for the blocked ranges, everything else is as strict
 * as for scripts, and the run is always fail-closed (a layer that cannot be
 * enforced refuses the run).
 */
export function buildBrowserSandboxPolicy({
  denyCidrs,
}: {
  denyCidrs: readonly string[];
}): SandboxPolicyInput {
  return {
    enabled: true,
    onUnavailable: "fail",
    resources: {
      // A browser is many processes and threads, and a lot of descriptors.
      cpuSeconds: 3600,
      memoryBytes: 1024 * 1024 * 1024,
      maxOpenFiles: 16_384,
      maxProcesses: 4096,
      maxOutputBytes: 64 * 1024 * 1024,
      maxFileSizeBytes: 1024 * 1024 * 1024,
    },
    filesystem: { mode: "scratch-only" },
    network: {
      mode: "unrestricted",
      allow: [],
      denyLinkLocalAndMetadata: true,
      denyCidrs: [...denyCidrs],
    },
    privilege: resolveDefaultSandboxProfile().privilege,
  };
}

/** The real directories the worker needs read access to, besides the system. */
export function resolveWorkerReadOnlyPaths({
  executablePath,
  resolve = (specifier: string) => Bun.resolveSync(specifier, import.meta.dir),
}: {
  executablePath: string;
  resolve?: (specifier: string) => string;
}): { paths: string[]; playwrightCore: string; playwrightTest: string } {
  const core = realpathSync(resolve("playwright-core"));
  const test = realpathSync(resolve("playwright/test"));
  const packageDir = ({ entry, name }: { entry: string; name: string }) => {
    const marker = `${path.sep}${name}${path.sep}`;
    const index = entry.lastIndexOf(marker);
    return index === -1 ? path.dirname(entry) : entry.slice(0, index + marker.length - 1);
  };
  const coreDir = packageDir({ entry: core, name: "playwright-core" });
  const testDir = packageDir({ entry: test, name: "playwright" });
  return {
    // `dirname(testDir)` holds the sibling link playwright resolves
    // `playwright-core` through; `coreDir` is where that link points.
    paths: [
      path.dirname(WORKER_ENTRY),
      path.dirname(testDir),
      testDir,
      coreDir,
      path.dirname(executablePath),
    ],
    playwrightCore: core,
    playwrightTest: test,
  };
}

/** Fold a worker's stdout events into the pieces an outcome needs. */
export class EventCollector {
  readonly steps: StepResult[] = [];
  final: FinalEvent | undefined;
  runningStep: { id: string; type: string } | undefined;
  launched = false;

  accept({ event }: { event: WorkerEvent }): void {
    switch (event.t) {
      case "launched": {
        this.launched = true;
        break;
      }
      case "stepStart": {
        this.runningStep = { id: event.id, type: event.type };
        break;
      }
      case "step": {
        this.steps.push(event.result);
        this.runningStep = undefined;
        break;
      }
      case "final": {
        this.final = event;
        break;
      }
    }
  }
}

/** The outcome for a finished process, from what it said and how it ended. */
export function outcomeFromProcess({
  result,
  events,
  durationMs,
  aborted,
}: {
  result: Extract<SandboxedProcessResult, { kind: "finished" }>;
  events: EventCollector;
  durationMs: number;
  aborted: boolean;
}): AttemptOutcome {
  if (events.final) {
    return { kind: "final", final: events.final, durationMs, stderr: result.stderr };
  }
  const base = {
    kind: "died" as const,
    ...(events.runningStep
      ? { lastStepId: events.runningStep.id, lastStepType: events.runningStep.type }
      : {}),
    completedSteps: events.steps,
    durationMs,
    stderr: result.stderr,
  };
  if (aborted) {
    return { ...base, reason: "aborted", message: "The check was cancelled." };
  }
  if (result.timedOut) {
    return {
      ...base,
      reason: "timeout",
      message: `The check ran out of time${events.runningStep ? ` during step "${events.runningStep.id}"` : ""}.`,
    };
  }
  if (result.outputExceeded) {
    return {
      ...base,
      reason: "output_exceeded",
      message: "The browser worker produced more output than allowed and was stopped.",
    };
  }
  const tail = result.stderr.trim().split("\n").slice(-3).join(" ").slice(0, 400);
  return {
    ...base,
    reason: "crashed",
    message: `The browser worker exited without a result (exit code ${result.exitCode ?? "unknown"})${tail ? `: ${tail}` : ""}.`,
  };
}

/** The sandboxed attempt runner used in production. */
export function createSandboxedAttemptRunner({
  denyCidrs,
}: {
  denyCidrs: readonly string[];
}): AttemptRunner {
  return {
    async run({ job, budgetMs, signal }) {
      const events = new EventCollector();
      const started = performance.now();
      const { paths, playwrightCore, playwrightTest } = resolveWorkerReadOnlyPaths({
        executablePath: job.executablePath,
      });
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      let aborted = false;
      const watch = () => {
        aborted = true;
      };
      signal?.addEventListener("abort", watch, { once: true });
      try {
        const result = await runSandboxedProcess({
          policy: buildBrowserSandboxPolicy({ denyCidrs }),
          readOnlyPaths: paths,
          env: {
            CHECKSTACK_PLAYWRIGHT_CORE: playwrightCore,
            CHECKSTACK_PLAYWRIGHT_TEST: playwrightTest,
            // Operator debugging: Playwright logs the browser's own output.
            ...(process.env.CHECKSTACK_BROWSER_DEBUG ? { DEBUG: "pw:browser" } : {}),
          },
          // The job (it carries the secrets) goes in a 0600 file of the private
          // scratch directory, which is removed with the run.
          stage: async ({ scratchDir }) => {
            const jobFile = path.join(scratchDir, "job.json");
            await writeFile(jobFile, JSON.stringify(job), { mode: 0o600 });
            return { cmd: [process.execPath, WORKER_ENTRY, jobFile] };
          },
          // The worker enforces the budget itself; this is the backstop that
          // also reaps a hung browser (a little later, so the worker's own
          // report wins when it can still speak).
          timeoutMs: budgetMs + 3000,
          signal: controller.signal,
          onStdoutLine: (line) => {
            const event = parseWorkerLine({ line });
            if (event) events.accept({ event });
          },
        });
        if (result.kind === "unavailable") {
          return { kind: "unavailable", message: result.message };
        }
        return outcomeFromProcess({
          result,
          events,
          durationMs: Math.round(performance.now() - started),
          aborted,
        });
      } finally {
        signal?.removeEventListener("abort", onAbort);
        signal?.removeEventListener("abort", watch);
      }
    },
  };
}
