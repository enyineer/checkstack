import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { executeBrowserRun, type BrowserRunRequest } from "./execute";
import type { FinalEvent } from "./protocol";
import { Semaphore } from "./semaphore";
import { startTestApp, TEST_APP_EMAIL, TEST_APP_PASSWORD, type TestApp } from "./testing/test-app";
import { createDirectAttemptRunner, testBrowserExecutable } from "./testing/direct-runner";

/**
 * The step engine against a real Chromium and a real web app (login form,
 * content that appears after a delay). Runs the worker directly; the sandboxed
 * run, its egress filter and the Chromium sandbox are covered by
 * `sandbox.it.test.ts`. Gated like the sandbox lane: it needs Playwright's
 * Chromium and a host where Chromium's own sandbox can start.
 */
const lane = Boolean(process.env.CHECKSTACK_IT) && Boolean(process.env.CHECKSTACK_IT_SANDBOX);

const options = {
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  blockedDomains: [],
  stepTimeoutMs: 4000,
  screenshots: { mode: "failure" as const, maxBytesEach: 200_000, maxBytesTotal: 2_000_000, maxCount: 40 },
};

describe.skipIf(!lane)("browser worker against a real browser", () => {
  let app: TestApp;
  beforeAll(() => {
    app = startTestApp();
  });
  afterAll(() => app.stop());

  async function run({
    steps,
    secrets = {},
    retry = false,
    extra = {},
    blockedDomains = [],
    allowedHosts = [],
    screenshotMode,
  }: {
    steps: BrowserStep[];
    secrets?: Record<string, string>;
    retry?: boolean;
    extra?: Partial<BrowserRunRequest>;
    blockedDomains?: string[];
    allowedHosts?: string[];
    screenshotMode?: "off" | "failure" | "all";
  }): Promise<{ final: FinalEvent; retriesUsed: number }> {
    const outcome = await executeBrowserRun({
      request: { steps, secrets, ...extra },
      timeoutMs: 45_000,
      options: {
        ...options,
        blockedDomains,
        allowedHosts,
        ...(screenshotMode ? { screenshots: { ...options.screenshots, mode: screenshotMode } } : {}),
      },
      executablePath: testBrowserExecutable(),
      caCertificates: [],
      createRunner: createDirectAttemptRunner,
      semaphore: new Semaphore(2),
      retryOnFailure: retry,
    });
    return outcome;
  }

  const loginSteps = (): BrowserStep[] => [
    { id: "open", type: "goto", url: `${app.url}/login` },
    { id: "email", type: "fill", target: { label: "Email address" }, value: TEST_APP_EMAIL },
    {
      id: "password",
      type: "fill",
      target: { label: "Password" },
      value: "${{ env.APP_PASSWORD }}",
      sensitive: true,
    },
    { id: "submit", type: "click", target: { role: "button", name: "Sign in", exact: true } },
    { id: "on_dashboard", type: "check", matcher: "toHaveURL", expected: { regex: "/dashboard$" } },
    { id: "order", type: "check", target: { text: "Order #1002" }, matcher: "toBeVisible" },
    { id: "count", type: "extract", target: { role: "listitem" }, from: "count", variable: "n" },
  ];

  it("keeps a screenshot for EVERY step of a login flow whose click navigates, or says why", async () => {
    const { final } = await run({
      steps: loginSteps(),
      secrets: { APP_PASSWORD: TEST_APP_PASSWORD },
      extra: {},
      screenshotMode: "all",
    });
    expect(final.passed).toBe(true);
    for (const step of final.steps) {
      expect(step.screenshot !== undefined || step.screenshotOmitted !== undefined).toBe(true);
    }
    // On this small app nothing is too large to keep: every step has a real picture.
    expect(final.steps.every((step) => step.screenshot !== undefined)).toBe(true);
    expect(final.screenshots).toHaveLength(final.steps.length);
  });

  it("logs in with a secret, waits for dynamic content and extracts a value", async () => {
    const { final } = await run({ steps: loginSteps(), secrets: { APP_PASSWORD: TEST_APP_PASSWORD } });
    expect(final.passed).toBe(true);
    expect(final.steps.map((step) => step.status)).toEqual(Array(7).fill("passed"));
    expect(final.steps.find((step) => step.id === "count")?.variables).toEqual({ n: "3" });
    expect(final.finalUrl).toEndWith("/dashboard");
    expect(final.vitals.ttfbMs).toBeGreaterThanOrEqual(0);
    expect(final.lastStatusCode).toBe(200);
  });

  it("a wrong secret is a failed check, not a transport failure", async () => {
    const { final } = await run({
      steps: [
        ...loginSteps().slice(0, 4),
        { id: "error_shown", type: "check", target: { role: "alert" }, matcher: "toBeHidden" },
      ],
      secrets: { APP_PASSWORD: "not the password" },
    });
    expect(final.passed).toBe(false);
    expect(final.failedStepId).toBe("error_shown");
    expect(final.failureClass).toBe("assertion");
    expect(final.transportFailure).toBe(false);
  });

  it("a missing element is locator_not_found with suggestions, matchCount 0 and a screenshot", async () => {
    const { final } = await run({
      steps: [
        { id: "open", type: "goto", url: `${app.url}/login` },
        {
          id: "typo",
          type: "click",
          target: { role: "button", name: "Sign inn" },
          timeoutMs: 1500,
        },
      ],
    });
    expect(final.passed).toBe(false);
    expect(final.failureClass).toBe("locator_not_found");
    expect(final.transportFailure).toBe(false);
    const failed = final.steps.find((step) => step.id === "typo");
    expect(failed?.matchCount).toBe(0);
    expect(failed?.suggestions?.[0]).toMatchObject({ role: "button", name: "Sign in" });
    expect(final.screenshots.some((shot) => shot.stepId === "typo")).toBe(true);
  });

  it("a count check passes on 0 elements when it asks for 0, and fails when it asks for more", async () => {
    const count = async (step: { expected: number; not?: boolean; name?: string }) => {
      const { final } = await run({
        steps: [
          { id: "open", type: "goto", url: `${app.url}/login` },
          {
            id: "count",
            type: "check",
            target: { role: "button", name: step.name ?? "Gone" },
            matcher: "toHaveCount",
            expected: step.expected,
            ...(step.not ? { not: true } : {}),
            timeoutMs: 1000,
          },
        ],
      });
      return final.passed ? "passed" : final.failureClass;
    };
    expect(await count({ expected: 0 })).toBe("passed");
    expect(await count({ expected: 3, not: true })).toBe("passed");
    expect(await count({ expected: 3 })).toBe("locator_not_found");
    expect(await count({ expected: 0, not: true })).toBe("locator_not_found");
    expect(await count({ expected: 1, name: "Sign in" })).toBe("passed");
    expect(await count({ expected: 0, name: "Sign in" })).toBe("assertion");
  });

  it("uses a locator fallback and counts it", async () => {
    const { final } = await run({
      steps: [
        { id: "open", type: "goto", url: `${app.url}/login` },
        {
          id: "submit",
          type: "check",
          target: { role: "button", name: "Gone", fallbacks: [{ role: "button", name: "Sign in" }] },
          matcher: "toBeVisible",
        },
      ],
    });
    expect(final.passed).toBe(true);
    expect(final.locatorFallbacksUsed).toBe(1);
    expect(final.steps[1]?.locatorUsed).toBe(1);
  });

  it("an HTTP 404 page is a completed navigation: the status is a metric", async () => {
    const { final } = await run({
      steps: [{ id: "open", type: "goto", url: `${app.url}/notfound` }],
    });
    expect(final.passed).toBe(true);
    expect(final.transportFailure).toBe(false);
    expect(final.lastStatusCode).toBe(404);
  });

  it("an unreachable host is a transport failure; a slow page is a navigation timeout", async () => {
    const refused = await run({
      steps: [{ id: "open", type: "goto", url: "http://127.0.0.1:1/", timeoutMs: 3000 }],
    });
    expect(refused.final.passed).toBe(false);
    expect(refused.final.transportFailure).toBe(true);
    const slow = await run({
      steps: [{ id: "open", type: "goto", url: `${app.url}/slow?ms=5000`, timeoutMs: 1000 }],
    });
    expect(slow.final.failureClass).toBe("navigation_timeout");
    expect(slow.final.transportFailure).toBe(true);
  });

  it("counts console errors and failed requests", async () => {
    const { final } = await run({
      steps: [{ id: "open", type: "goto", url: `${app.url}/console-error` }],
    });
    expect(final.consoleErrors).toBeGreaterThanOrEqual(1);
    expect(final.failedRequests).toBeGreaterThanOrEqual(1);
  });

  it("blocks third-party domains and counts the blocked requests", async () => {
    const { final } = await run({
      steps: [
        {
          id: "open",
          type: "goto",
          url: `${app.url}/third-party?tracker=${encodeURIComponent("http://ads.tracker-example.test")}`,
        },
        { id: "ready", type: "check", target: { text: "ready" }, matcher: "toBeVisible" },
      ],
      blockedDomains: ["tracker-example.test"],
    });
    expect(final.passed).toBe(true);
    expect(final.blockedRequests).toBeGreaterThanOrEqual(1);
  });

  describe("allowed hosts", () => {
    /** A second host on this machine, which records every request it gets. */
    let other: TestApp;
    beforeAll(() => {
      other = startTestApp({ hostname: "127.0.0.2" });
    });
    afterAll(() => other.stop());

    const allowedHosts = ["127.0.0.1"];
    const typeSecret: BrowserStep = {
      id: "type",
      type: "fill",
      target: { label: "Secret field" },
      value: "${{ env.TOKEN }}",
      sensitive: true,
      timeoutMs: 2000,
    };
    const secrets = { TOKEN: "hunter2-very-secret" };

    it("compares a URL after its references are filled in", async () => {
      const steps: BrowserStep[] = [{ id: "open", type: "goto", url: "${{ env.BASE_URL }}/login" }];
      const inside = await run({ steps, secrets: { BASE_URL: app.url }, allowedHosts });
      expect(inside.final.passed).toBe(true);
      const outside = await run({ steps, secrets: { BASE_URL: other.url }, allowedHosts });
      expect(outside.final.transportFailure).toBe(true);
      expect(outside.final.message).toContain("not one of the allowed hosts");
      expect(other.requests()).toEqual([]);
    });

    it("follows no redirect to another host", async () => {
      const { final } = await run({
        steps: [
          { id: "open", type: "goto", url: `${app.url}/redirect?to=${other.url}/echo` },
          typeSecret,
        ],
        secrets,
        allowedHosts,
      });
      expect(final.transportFailure).toBe(true);
      expect(final.failedStepId).toBe("open");
      expect(final.message).toContain("127.0.0.2");
      expect(other.requests()).toEqual([]);
    });

    for (const target of ["_self", "_blank"]) {
      for (const redirected of [false, true]) {
        it(`types nothing after a link to another host (${target}${redirected ? ", redirected" : ""})`, async () => {
          const away = `${other.url}/echo`;
          const to = redirected ? `${app.url}/redirect?to=${away}` : away;
          const { final } = await run({
            steps: [
              {
                id: "open",
                type: "goto",
                url: `${app.url}/link?target=${target}&to=${encodeURIComponent(to)}`,
              },
              { id: "leave", type: "click", target: { text: "Leave" } },
              typeSecret,
            ],
            secrets,
            allowedHosts,
          });
          expect(final.passed).toBe(false);
          expect(final.message).toContain("127.0.0.2");
          expect(final.steps.find((step) => step.id === "type")?.status).not.toBe("passed");
        });
      }
    }

    it("does not compare the frames a page loads", async () => {
      const { final } = await run({
        steps: [
          {
            id: "open",
            type: "goto",
            url: `${app.url}/frame?to=${encodeURIComponent(`${other.url}/login`)}`,
          },
          { id: "ready", type: "check", target: { text: "ready" }, matcher: "toBeVisible" },
        ],
        allowedHosts,
      });
      expect(final.passed).toBe(true);
      expect(other.requests()).toContain("/login");
    });
  });

  it("refuses a non-http URL", async () => {
    const { final } = await run({
      steps: [{ id: "open", type: "goto", url: "file:///etc/passwd" }],
    });
    expect(final.passed).toBe(false);
    expect(final.transportFailure).toBe(true);
    expect(final.message).toContain("only http and https");
  });

  it("runs a script step with page and expect, captures console and exposes the result", async () => {
    const { final } = await run({
      steps: [
        { id: "open", type: "goto", url: `${app.url}/dashboard` },
        {
          id: "script",
          type: "script",
          code: "await expect(page.getByText('Order #1001')).toBeVisible(); console.log('seen'); return 7;",
        },
        { id: "use", type: "check", matcher: "toHaveTitle", expected: "Dashboard - test app" },
      ],
    });
    expect(final.passed).toBe(true);
    const script = final.steps.find((step) => step.id === "script");
    expect(script?.variables).toEqual({ result: "7" });
    expect(script?.console).toEqual(["seen"]);
  });

  it("a throwing script is script_error (a result), not a transport failure", async () => {
    const { final } = await run({
      steps: [
        { id: "open", type: "goto", url: `${app.url}/dashboard` },
        { id: "boom", type: "script", code: "throw new Error('nope')" },
      ],
    });
    expect(final.failureClass).toBe("script_error");
    expect(final.transportFailure).toBe(false);
  });

  it("masks a typed secret in the screenshot and in every text", async () => {
    const secret = "hunter2-very-secret";
    const { final } = await run({
      steps: [
        { id: "open", type: "goto", url: `${app.url}/echo` },
        {
          id: "type",
          type: "fill",
          target: { label: "Secret field" },
          value: "${{ env.TOKEN }}",
          sensitive: true,
        },
        {
          id: "leak",
          type: "extract",
          target: { css: "#mirror" },
          from: "text",
          variable: "seen",
        },
        { id: "fail", type: "check", target: { text: "never appears" }, matcher: "toBeVisible", timeoutMs: 500 },
      ],
      secrets: { TOKEN: secret },
    });
    expect(JSON.stringify(final)).not.toContain(secret);
    expect(final.steps.find((step) => step.id === "leak")?.variables?.seen).toBe("••••••");
    const shot = final.screenshots.find((candidate) => candidate.stepId === "fail");
    expect(shot?.maskedElements).toBeGreaterThanOrEqual(1);
  });

  it("Test now with upToStep returns the final screenshot and the page elements", async () => {
    const { final } = await run({
      steps: loginSteps(),
      secrets: { APP_PASSWORD: TEST_APP_PASSWORD },
      extra: { upToStep: "email", snapshot: true },
    });
    expect(final.passed).toBe(true);
    expect(final.steps.map((step) => step.id)).toEqual(["open", "email"]);
    expect(final.snapshot?.elements.length).toBeGreaterThan(2);
    const button = final.snapshot?.elements.find(
      (element) => element.role === "button" && element.name === "Sign in",
    );
    expect(button?.locator).toEqual({ role: "button", name: "Sign in", exact: true });
    expect(button?.matches).toBe(1);
    expect(button?.box.width).toBeGreaterThan(10);
    expect(final.screenshots.length).toBeGreaterThanOrEqual(1);
  });

  it("retries a failing flow once in a fresh browser and reports retriesUsed", async () => {
    const steps: BrowserStep[] = [
      { id: "open", type: "goto", url: `${app.url}/login` },
      { id: "nope", type: "check", target: { text: "never" }, matcher: "toBeVisible", timeoutMs: 400 },
    ];
    const outcome = await run({ steps, retry: true });
    expect(outcome.retriesUsed).toBe(1);
    expect(outcome.final.passed).toBe(false);
  });
});
