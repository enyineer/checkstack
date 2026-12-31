import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { CollectorRegistryStore, StrategyRegistry } from "@checkstack/healthcheck-execution";
import { BrowserFlowCollector } from "./flow-collector";
import { pluginMetadata } from "./plugin-metadata";
import { BrowserUnavailableError } from "./execute";
import { BrowserHealthCheckStrategy, resolveBrowserConcurrency } from "./strategy";
import { Semaphore } from "./semaphore";
import { browserStrategyConfigSchema, workerOptionsFor, DEVICE_PROFILES } from "./config";
import { passingFinal, scriptedRunner } from "./testing/fakes";
import { TRACKER_BLOCKLIST } from "./worker/domain-block";

const unavailable = {
  available: false as const,
  code: "no-browser" as const,
  reason: "No browser is installed here.",
  detail: "This node has no browser.",
};
const available = { available: true as const, executablePath: "/usr/bin/chromium" };

describe("browser strategy config", () => {
  it("is described and bounded (the registration audit)", () => {
    expect(auditConfigBounds({ schema: browserStrategyConfigSchema })).toEqual([]);
  });

  it("refuses CIDRs that are not addresses (they end up in a firewall ruleset)", () => {
    for (const cidr of ["10.0.0.0/8 } accept", "10.0.0.0/33", "banana", "10.0.0.0/8\n"]) {
      expect(browserStrategyConfigSchema.safeParse({ egressDenyCidrs: [cidr] }).success).toBe(false);
    }
    expect(
      browserStrategyConfigSchema.safeParse({ egressDenyCidrs: ["10.0.0.0/8", "fd00::/8", "192.168.1.5"] })
        .success,
    ).toBe(true);
  });

  it("validates the proxy URL and requires a username for a password", () => {
    expect(browserStrategyConfigSchema.safeParse({ proxyUrl: "proxy.local:3128" }).success).toBe(false);
    expect(
      browserStrategyConfigSchema.safeParse({ proxyUrl: "http://p:3128", proxyPassword: "x" }).success,
    ).toBe(false);
    expect(browserStrategyConfigSchema.safeParse({ proxyUrl: "http://p:3128" }).success).toBe(true);
  });

  it("maps the device preset, locale and tracker blocking onto the worker options", () => {
    const config = browserStrategyConfigSchema.parse({
      device: "mobile",
      locale: "de-DE",
      timezone: "Europe/Berlin",
      blockTrackers: true,
      blockedDomains: ["ads.example.com", "*.cdn.example.net"],
    });
    const options = workerOptionsFor({ config, blocklist: TRACKER_BLOCKLIST });
    expect(options).toMatchObject({
      viewport: DEVICE_PROFILES.mobile.viewport,
      isMobile: true,
      hasTouch: true,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
    });
    expect(options.blockedDomains).toContain("google-analytics.com");
    expect(options.blockedDomains).toContain("ads.example.com");
    expect(options.blockedDomains).toContain("cdn.example.net");
  });
});

describe("browser strategy capabilities", () => {
  it("declares how many browsers it runs at once, so no run waits inside its own timeout", () => {
    const strategy = new BrowserHealthCheckStrategy({ semaphore: new Semaphore(5) });
    expect(strategy.capabilities).toMatchObject({ heavy: true, maxConcurrent: 5 });
  });
});

describe("browser strategy readiness and availability", () => {
  it("reports why a node cannot run browsers", () => {
    const strategy = new BrowserHealthCheckStrategy({ assess: () => unavailable });
    expect(strategy.readiness()).toEqual({
      ready: false,
      code: "missing",
      needs: "browser",
      reason: unavailable.reason,
    });
    expect(new BrowserHealthCheckStrategy({ assess: () => available }).readiness()).toEqual({ ready: true });
  });

  it("a run on an unready node fails loudly with the same reason, before any browser starts", async () => {
    const strategy = new BrowserHealthCheckStrategy({ assess: () => unavailable });
    await expect(strategy.createClient({ config: { timeout: 30_000 } })).rejects.toThrow(
      BrowserUnavailableError,
    );
    await expect(strategy.createClient({ config: { timeout: 30_000 } })).rejects.toThrow(
      "No browser is installed here.",
    );
  });

  it("builds the runner with the default blocked ranges plus the check's own", async () => {
    const seen: string[][] = [];
    const runner = scriptedRunner({
      outcomes: [{ kind: "final", final: passingFinal({ steps: [{ id: "a", type: "goto", url: "https://x.test" }] }), durationMs: 1, stderr: "" }],
    });
    const strategy = new BrowserHealthCheckStrategy({
      assess: () => available,
      resolveExtraCertificates: async () => [],
      createRunner: ({ denyCidrs }) => {
        seen.push([...denyCidrs]);
        return runner;
      },
    });
    const connected = await strategy.createClient({
      config: { timeout: 30_000, egressDenyCidrs: ["10.1.0.0/16"] },
    });
    await connected.client.exec({ steps: [{ id: "a", type: "goto", url: "https://x.test" }], secrets: {} });
    expect(seen[0]).toEqual(expect.arrayContaining(["169.254.0.0/16", "fe80::/10", "10.1.0.0/16"]));
    expect(runner.jobs[0]?.options.screenshots.mode).toBe("failure");
  });

  it("hands the allowed hosts to the worker", async () => {
    const runner = scriptedRunner({
      outcomes: [{ kind: "final", final: passingFinal({ steps: [{ id: "a", type: "goto", url: "https://x.test" }] }), durationMs: 1, stderr: "" }],
    });
    const strategy = new BrowserHealthCheckStrategy({
      assess: () => available,
      resolveExtraCertificates: async () => [],
      createRunner: () => runner,
    });
    const { client } = await strategy.createClient({
      config: { timeout: 30_000, allowedHosts: ["x.test"] },
    });
    await client.exec({ steps: [{ id: "a", type: "goto", url: "https://x.test" }], secrets: {} });
    expect(runner.jobs[0]?.options.allowedHosts).toEqual(["x.test"]);
  });

  it("registers with the platform registries (every registration audit passes)", () => {
    const strategies = new StrategyRegistry();
    const collectors = new CollectorRegistryStore();
    strategies.register({
      strategy: new BrowserHealthCheckStrategy({ assess: () => available }),
      owner: pluginMetadata,
    });
    collectors.register({ collector: new BrowserFlowCollector(), owner: pluginMetadata });
    expect(strategies.getStrategy("healthcheck-browser.browser")).toBeDefined();
    expect(collectors.getCollectorsForPlugin({ pluginId: "healthcheck-browser" })).toHaveLength(1);
  });
});

describe("resolveBrowserConcurrency", () => {
  it("defaults to 2 and accepts 1 to 32", () => {
    expect(resolveBrowserConcurrency({ env: {} })).toBe(2);
    expect(resolveBrowserConcurrency({ env: { CHECKSTACK_BROWSER_MAX_CONCURRENCY: "4" } })).toBe(4);
    for (const bad of ["0", "-1", "x", "99", "1.5"]) {
      expect(resolveBrowserConcurrency({ env: { CHECKSTACK_BROWSER_MAX_CONCURRENCY: bad } })).toBe(2);
    }
  });
});
