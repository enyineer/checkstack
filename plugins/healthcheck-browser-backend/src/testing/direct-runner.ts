import path from "node:path";
import { chromium } from "playwright-core";
import {
  EventCollector,
  WORKER_ENTRY,
  type AttemptOutcome,
  type AttemptRunner,
} from "../sandbox-runner";
import { parseWorkerLine } from "../protocol";

/**
 * Test-only runner: the same worker, started directly (no OS sandbox), so the
 * step engine can be tested on a developer machine. Production never uses it:
 * the sandboxed runner is the only one the strategy builds.
 */
export function createDirectAttemptRunner(): AttemptRunner {
  return {
    async run({ job, budgetMs }): Promise<AttemptOutcome> {
      const started = performance.now();
      const events = new EventCollector();
      const proc = Bun.spawn({
        cmd: [process.execPath, WORKER_ENTRY],
        cwd: path.dirname(WORKER_ENTRY),
        stdin: new Blob([JSON.stringify(job)]),
        stdout: "pipe",
        stderr: "pipe",
         detached: true as const ,
      });
      const killGroup = () => {
        try {
          process.kill(-proc.pid, "SIGKILL");
        } catch {
          // The group is already gone.
        }
      };
      const timer = setTimeout(killGroup, budgetMs + 3000);
      const [out, stderr] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      clearTimeout(timer);
      // Whatever the worker left behind (a browser that did not close) goes too.
      killGroup();
      for (const line of out.split("\n")) {
        const event = parseWorkerLine({ line });
        if (event) events.accept({ event });
      }
      const durationMs = Math.round(performance.now() - started);
      if (events.final) return { kind: "final", final: events.final, durationMs, stderr };
      return {
        kind: "died",
        reason: "crashed",
        message: `worker exited without a result: ${stderr.slice(0, 500)}`,
        completedSteps: events.steps,
        durationMs,
        stderr,
      };
    },
  };
}

/** The Chromium to drive in tests: the env override, else Playwright's own install. */
export function testBrowserExecutable(): string {
  return process.env.CHECKSTACK_BROWSER_EXECUTABLE ?? chromium.executablePath();
}
