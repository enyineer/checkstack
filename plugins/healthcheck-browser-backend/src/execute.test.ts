import { describe, expect, it } from "bun:test";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { BrowserUnavailableError, executeBrowserRun, finalFromDeath } from "./execute";
import { Semaphore } from "./semaphore";
import { failingFinal, passingFinal, scriptedRunner } from "./testing/fakes";

const steps: BrowserStep[] = [
  { id: "open", type: "goto", url: "https://example.test/" },
  { id: "click", type: "click", target: { role: "button", name: "Go" } },
  { id: "done", type: "check", target: { text: "Done" }, matcher: "toBeVisible" },
];

const options = {
  viewport: { width: 1280, height: 720 },
  stepTimeoutMs: 5000,
  screenshots: { mode: "failure" as const, maxBytesEach: 100_000, maxBytesTotal: 1_000_000, maxCount: 40 },
};

function run({
  runner,
  retryOnFailure = true,
  timeoutMs = 30_000,
  semaphore = new Semaphore(1),
  signal,
}: {
  runner: ReturnType<typeof scriptedRunner>;
  retryOnFailure?: boolean;
  timeoutMs?: number;
  semaphore?: Semaphore;
  signal?: AbortSignal;
}) {
  return executeBrowserRun({
    request: { steps, secrets: {} },
    timeoutMs,
    options,
    executablePath: "/usr/bin/chromium",
    caCertificates: ["PEM"],
    createRunner: () => runner,
    semaphore,
    retryOnFailure,
    signal,
  });
}

describe("executeBrowserRun", () => {
  it("passes a job with the budget, the certificates and the validated options to the worker", async () => {
    const runner = scriptedRunner({
      outcomes: [{ kind: "final", final: passingFinal({ steps }), durationMs: 10, stderr: "" }],
    });
    const outcome = await run({ runner });
    expect(outcome.retriesUsed).toBe(0);
    const job = runner.jobs[0]!;
    expect(job.caCertificates).toEqual(["PEM"]);
    expect(job.options.budgetMs).toBeLessThanOrEqual(30_000 - 1500);
    expect(job.options.deviceScaleFactor).toBe(1);
  });

  it("retries a failed flow once in a fresh run and reports retriesUsed 1", async () => {
    const runner = scriptedRunner({
      outcomes: [
        { kind: "final", final: failingFinal({ steps, failedId: "click", failureClass: "locator_not_found" }), durationMs: 10, stderr: "" },
        { kind: "final", final: passingFinal({ steps }), durationMs: 10, stderr: "" },
      ],
    });
    const outcome = await run({ runner });
    expect(runner.jobs).toHaveLength(2);
    expect(outcome.final.passed).toBe(true);
    expect(outcome.retriesUsed).toBe(1);
    expect(outcome.firstFailure).toMatchObject({ stepId: "click", failureClass: "locator_not_found" });
  });

  it("a flow that fails twice reports the second failure, with one retry used", async () => {
    const runner = scriptedRunner({
      outcomes: [
        { kind: "final", final: failingFinal({ steps, failedId: "click" }), durationMs: 1, stderr: "" },
        { kind: "final", final: failingFinal({ steps, failedId: "done", message: "second" }), durationMs: 1, stderr: "" },
      ],
    });
    const outcome = await run({ runner });
    expect(outcome.final.failedStepId).toBe("done");
    expect(outcome.retriesUsed).toBe(1);
  });

  it("does not retry when retry is off, for configuration errors, or when the test asks for a snapshot", async () => {
    const failing = {
      kind: "final" as const,
      final: failingFinal({ steps, failedId: "click" }),
      durationMs: 1,
      stderr: "",
    };
    const off = scriptedRunner({ outcomes: [failing] });
    await run({ runner: off, retryOnFailure: false });
    expect(off.jobs).toHaveLength(1);

    const config = scriptedRunner({
      outcomes: [
        {
          kind: "final",
          final: failingFinal({
            steps,
            failedId: "open",
            failureClass: "transport",
            transportFailure: true,
            message: "Configuration: only http and https pages can be opened",
          }),
          durationMs: 1,
          stderr: "",
        },
      ],
    });
    await run({ runner: config });
    expect(config.jobs).toHaveLength(1);

    const snapshot = scriptedRunner({ outcomes: [failing] });
    await executeBrowserRun({
      request: { steps, secrets: {}, snapshot: true },
      timeoutMs: 30_000,
      options,
      executablePath: "/x",
      caCertificates: [],
      createRunner: () => snapshot,
      semaphore: new Semaphore(1),
      retryOnFailure: true,
    });
    expect(snapshot.jobs).toHaveLength(1);
  });

  it("does not retry when too little time is left", async () => {
    const runner = scriptedRunner({
      outcomes: [{ kind: "final", final: failingFinal({ steps, failedId: "click" }), durationMs: 1, stderr: "" }],
    });
    await run({ runner, timeoutMs: 6000 });
    expect(runner.jobs).toHaveLength(1);
  });

  it("an unavailable sandbox surfaces as BrowserUnavailableError (never silently)", async () => {
    const runner = scriptedRunner({ outcomes: [{ kind: "unavailable", message: "no userns" }] });
    await expect(run({ runner })).rejects.toBeInstanceOf(BrowserUnavailableError);
  });

  it("a worker that dies becomes a transport failure naming the step it died in", async () => {
    const runner = scriptedRunner({
      outcomes: [
        {
          kind: "died",
          reason: "timeout",
          message: 'The check ran out of time during step "open".',
          lastStepId: "open",
          lastStepType: "goto",
          completedSteps: [],
          durationMs: 100,
          stderr: "",
        },
      ],
    });
    const outcome = await run({ runner, retryOnFailure: false });
    expect(outcome.final.transportFailure).toBe(true);
    expect(outcome.final.failureClass).toBe("navigation_timeout");
    expect(outcome.final.failedStepId).toBe("open");
    expect(outcome.final.steps.map((step) => step.status)).toEqual(["failed", "skipped", "skipped"]);
  });

  it("waits for a slot and gives it back, also when the run throws", async () => {
    const semaphore = new Semaphore(1);
    const runner = scriptedRunner({
      outcomes: [
        () => {
          throw new Error("boom");
        },
      ],
    });
    await expect(run({ runner, semaphore })).rejects.toThrow("boom");
    expect(semaphore.active).toBe(0);
  });

  it("reports how long it queued for a busy node", async () => {
    const semaphore = new Semaphore(1);
    const held = await semaphore.acquire({ maxWaitMs: 10 });
    const runner = scriptedRunner({
      outcomes: [{ kind: "final", final: passingFinal({ steps }), durationMs: 1, stderr: "" }],
    });
    const pending = run({ runner, semaphore });
    await Bun.sleep(60);
    held.release();
    expect((await pending).queuedMs).toBeGreaterThanOrEqual(40);
  });
});

describe("finalFromDeath", () => {
  it("a crash without a running step still lists every step as skipped", () => {
    const final = finalFromDeath({
      outcome: {
        kind: "died",
        reason: "crashed",
        message: "exited",
        completedSteps: [],
        durationMs: 1,
        stderr: "",
      },
      steps,
    });
    expect(final.passed).toBe(false);
    expect(final.failureClass).toBe("transport");
    expect(final.steps.every((step) => step.status === "skipped")).toBe(true);
  });
});
