import { test, expect, seedOncePerWorker } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * Layout guard for the problem page: nothing may force the document wider than
 * the viewport at phone and tablet widths, and the default view must not show a
 * raw plugin id (`plugin.thing`).
 */
const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const WIDTHS = [320, 360, 375, 768] as const;

async function orpc<T = Record<string, unknown>>(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown,
): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, { data: { json: input } });
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${await res.text().catch(() => "")}`,
  ).toBeTruthy();
  const body = (await res.json()) as { json?: T };
  return (body.json ?? body) as T;
}

async function horizontalOverflow({ page }: { page: Page }): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe("problem page layout", () => {
  let problemId = "";

  // Seed once per worker: `fullyParallel` re-runs beforeAll per test in the same
  // process, where the module-level NS (and so every name) is unchanged.
  const seedOnce = seedOncePerWorker();
  test.beforeAll(async ({ request }) => {
    await seedOnce(async () => {
      const system = await orpc<{ id: string }>(request, "catalog", "createSystem", {
        name: `Problem layout ${NS}`,
      });
      await orpc(request, "healthcheck", "createAndAssign", {
        configuration: {
          name: `A check with a rather long name to test wrapping ${NS}`,
          strategyId: "healthcheck-tcp.tcp",
          config: { host: "127.0.0.1", port: 1, timeout: 1000 },
          intervalSeconds: 10,
          collectors: [],
    },
    systemId: system.id,
    enabled: true,
    stateThresholds: {
      mode: "consecutive",
      healthy: { minSuccessCount: 1 },
      degraded: { minFailureCount: 1 },
      unhealthy: { minFailureCount: 1 },
    },
    });
    await expect
      .poll(
        async () => {
          const list = await orpc<{ problems: Array<{ id: string }> }>(
            request,
            "problems",
            "listProblems",
            { systemId: system.id },
          );
          problemId = list.problems[0]?.id ?? "";
          return problemId;
        },
        { timeout: 120_000, intervals: [2000] },
      )
      .not.toBe("");
    });
  });

  for (const width of WIDTHS) {
    test(`does not overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/problems/${problemId}`, { timeout: NAV });
      await expect(page.getByTestId("problem-headline")).toBeVisible({ timeout: NAV });
      expect(await horizontalOverflow({ page })).toBeLessThanOrEqual(1);
      // Open the folds: the details must fit too.
      for (const name of [/Technical details/, /Raw evidence/]) {
        const toggle = page.getByRole("button", { name }).first();
        if (await toggle.isVisible()) await toggle.click();
      }
      expect(await horizontalOverflow({ page })).toBeLessThanOrEqual(1);
      const text = (await page.locator("body").textContent()) ?? "";
      const [defaultView = ""] = text.split("Technical details");
      expect(defaultView).not.toMatch(/\bhealthcheck-[a-z]+\.[a-z-]+\b/);
    });
  }
});
