import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { networkInterfaces } from "node:os";
import { detectSandboxCapabilities } from "@checkstack/backend-api/sandbox";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { assessBrowserAvailability } from "./availability";
import { executeBrowserRun } from "./execute";
import type { FinalEvent } from "./protocol";
import { createSandboxedAttemptRunner } from "./sandbox-runner";
import { Semaphore } from "./semaphore";
import { startTestApp, TEST_APP_EMAIL, TEST_APP_PASSWORD, type TestApp } from "./testing/test-app";
import { testBrowserExecutable } from "./testing/direct-runner";

/**
 * The browser inside the REAL kernel sandbox (bubblewrap + slirp4netns +
 * nftables), with Chromium's own sandbox on. Gated like the script sandbox
 * lane (`CHECKSTACK_IT` + `CHECKSTACK_IT_SANDBOX`); with the lane on, a host
 * that lacks a primitive FAILS the suite instead of skipping it.
 *
 * The web app listens on every interface. Two addresses of this host reach it:
 * its ordinary address (allowed) and `CHECKSTACK_IT_DENIED_IP`, an extra address
 * on the host (the CI step adds one to the loopback interface) that the checks
 * put in their blocked ranges. The same URL works with the range off and fails
 * with it on, so every "blocked" verdict is the kernel filter, not an
 * unreachable host.
 */
const lane = Boolean(process.env.CHECKSTACK_IT) && Boolean(process.env.CHECKSTACK_IT_SANDBOX);

function hostIpv4(): string {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  throw new Error("no non-loopback IPv4 address on this host to reach the test app on");
}

const options = {
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  blockedDomains: [],
  stepTimeoutMs: 6000,
  screenshots: { mode: "failure" as const, maxBytesEach: 200_000, maxBytesTotal: 2_000_000, maxCount: 40 },
};

describe.skipIf(!lane)("browser worker inside the kernel sandbox", () => {
  let app: TestApp;
  let allowed: string;
  let denied: string;

  beforeAll(() => {
    const availability = assessBrowserAvailability({
      caps: detectSandboxCapabilities(),
      env: { CHECKSTACK_BROWSER_EXECUTABLE: testBrowserExecutable() },
    });
    if (!availability.available) {
      throw new Error(`The sandbox lane is on but this host cannot run browsers: ${availability.reason}`);
    }
    const deniedIp = process.env.CHECKSTACK_IT_DENIED_IP;
    if (!deniedIp) {
      throw new Error(
        "Set CHECKSTACK_IT_DENIED_IP to an extra address of this host (sudo ip addr add 10.99.99.1/32 dev lo).",
      );
    }
    app = startTestApp({ hostname: "0.0.0.0" });
    allowed = `http://${hostIpv4()}:${app.port}`;
    denied = `http://${deniedIp}:${app.port}`;
  });
  afterAll(() => app?.stop());

  async function run({
    steps,
    denyCidrs = [],
    secrets = {},
    timeoutMs = 60_000,
  }: {
    steps: BrowserStep[];
    denyCidrs?: string[];
    secrets?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<FinalEvent> {
    const { final } = await executeBrowserRun({
      request: { steps, secrets },
      timeoutMs,
      options,
      executablePath: testBrowserExecutable(),
      caCertificates: [],
      createRunner: () =>
        createSandboxedAttemptRunner({ denyCidrs: ["169.254.0.0/16", ...denyCidrs] }),
      semaphore: new Semaphore(1),
      retryOnFailure: false,
    });
    return final;
  }

  const deniedCidr = () => `${new URL(denied).hostname}/32`;

  it("logs in through the sandboxed network with Chromium's own sandbox on", async () => {
    const final = await run({
      steps: [
        { id: "open", type: "goto", url: `${allowed}/login` },
        { id: "email", type: "fill", target: { label: "Email address" }, value: TEST_APP_EMAIL },
        {
          id: "pw",
          type: "fill",
          target: { label: "Password" },
          value: "${{ env.APP_PASSWORD }}",
          sensitive: true,
        },
        { id: "go", type: "click", target: { role: "button", name: "Sign in", exact: true } },
        { id: "order", type: "check", target: { text: "Order #1002" }, matcher: "toBeVisible" },
      ],
      secrets: { APP_PASSWORD: TEST_APP_PASSWORD },
    });
    expect(final.message).toBeUndefined();
    expect(final.passed).toBe(true);
    expect(final.browserVersion).toBeTruthy();
  });

  it("control: the denied address is reachable until it is put in the blocked ranges", async () => {
    const final = await run({ steps: [{ id: "open", type: "goto", url: `${denied}/login` }] });
    expect(final.passed).toBe(true);
  });

  it("cannot reach a blocked range directly", async () => {
    const final = await run({
      denyCidrs: [deniedCidr()],
      steps: [{ id: "open", type: "goto", url: `${denied}/login`, timeoutMs: 4000 }],
    });
    expect(final.passed).toBe(false);
    expect(final.transportFailure).toBe(true);
  });

  it("cannot be redirected into a blocked range", async () => {
    const target = `${allowed}/redirect?to=${encodeURIComponent(`${denied}/login`)}`;
    const control = await run({ steps: [{ id: "open", type: "goto", url: target }] });
    expect(control.passed).toBe(true);
    expect(control.finalUrl).toContain(new URL(denied).hostname);
    const blocked = await run({
      denyCidrs: [deniedCidr()],
      steps: [{ id: "open", type: "goto", url: target, timeoutMs: 4000 }],
    });
    expect(blocked.passed).toBe(false);
    expect(blocked.transportFailure).toBe(true);
  });

  it("cannot open a WebSocket to a blocked range", async () => {
    const page = (deniedRange: string[]) =>
      run({
        denyCidrs: deniedRange,
        steps: [
          {
            id: "open",
            type: "goto",
            url: `${allowed}/ws-page?to=${encodeURIComponent(`ws://${new URL(denied).host}/ws`)}`,
          },
          {
            id: "state",
            type: "extract",
            target: { css: "#state" },
            from: "text",
            variable: "state",
          },
          { id: "settle", type: "script", code: "await page.waitForTimeout(1500); return await page.locator('#state').innerText();" },
        ],
      });
    const control = await page([]);
    expect(control.steps.find((step) => step.id === "settle")?.variables?.result).toBe("open");
    const blocked = await page([deniedCidr()]);
    expect(blocked.steps.find((step) => step.id === "settle")?.variables?.result).not.toBe("open");
  });

  it("reaps the browser's whole process group when the budget runs out", async () => {
    const browserProcesses = () =>
      Number(
        Bun.spawnSync(["sh", "-c", "pgrep -f '[c]hromium|[c]hrome' | wc -l"]).stdout.toString().trim(),
      );
    const before = browserProcesses();
    const runner = createSandboxedAttemptRunner({ denyCidrs: [] });
    const outcome = await runner.run({
      budgetMs: 2500,
      job: {
        executablePath: testBrowserExecutable(),
        caCertificates: [],
        secrets: {},
        steps: [{ id: "open", type: "goto", url: `${allowed}/slow?ms=60000` }],
        options: {
          ...options,
          deviceScaleFactor: 1,
          isMobile: false,
          hasTouch: false,
          blockedDomains: [],
          allowedHosts: [],
          budgetMs: 2500,
          snapshot: false,
        },
      },
    });
    // The worker stops itself at its budget and reports a failed flow ("final");
    // the host's kill at budget + 3 s is only the backstop for a worker that
    // hangs ("died"). Either way the run must not outlive its budget and must
    // leave no browser process behind, which is what this test pins.
    expect(["final", "died"]).toContain(outcome.kind);
    if (outcome.kind === "final") expect(outcome.final.passed).toBe(false);
    await Bun.sleep(1500);
    expect(browserProcesses()).toBeLessThanOrEqual(before);
  });
});
