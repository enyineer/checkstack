import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * Dashboards on a phone and on a wall screen: no panel is much taller than what
 * it shows (DEF-12), nothing is wider than the screen, and unsaved changes are
 * not lost inside the app (late/5).
 */
const NAV = 30_000;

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

const overflow = ({ page }: { page: Page }) =>
  page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );

const query = (metric: string, refId = "A") => ({
  refId,
  dataSourceId: "healthcheck.metrics",
  query: { metric },
  hidden: false,
});

test.describe("dashboards", () => {
  let runbook = "";
  let dashboardId = "";
  let token = "";
  let wallLinkId = "";

  test.beforeAll(async ({ request }) => {
    const ns = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
    runbook = `Runbook ${ns}`;
    const system = await orpc<{ id: string }>(request, "catalog", "createSystem", {
      name: `Shop ${ns}`,
    });
    // A check on a closed port fails within seconds, so the chart has data.
    await orpc(request, "healthcheck", "createAndAssign", {
      configuration: {
        name: `Shop check ${ns}`,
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
    const dashboard = await orpc<{ id: string }>(request, "dashboards", "createDashboard", {
      systemId: system.id,
      visibility: "public",
      title: `Shop overview ${ns}`,
      panels: [
        {
          id: "text",
          type: "dashboards.text",
          title: "Runbook",
          gridPos: { x: 0, y: 0, w: 12, h: 8 },
          queries: [],
          options: { markdown: runbook },
        },
        {
          id: "stat",
          type: "dashboards.stat",
          title: "Failed runs",
          gridPos: { x: 12, y: 0, w: 12, h: 8 },
          queries: [query("failures")],
          options: {},
        },
        {
          id: "chart",
          type: "dashboards.timeseries",
          title: "Latency",
          gridPos: { x: 0, y: 8, w: 24, h: 8 },
          queries: [query("failures"), query("latencyP95", "B")],
          options: {},
        },
        {
          id: "health",
          type: "dashboards.widget",
          title: "System health",
          gridPos: { x: 0, y: 16, w: 24, h: 8 },
          queries: [],
          options: { widgetId: "dashboard.system-health", height: "auto" },
        },
      ],
    });
    dashboardId = dashboard.id;
    const link = await orpc<{ token: string; wallLink: { id: string } }>(request, "triage", "createWallLink", {
      name: `Lobby ${ns}`,
      view: "dashboards.dashboard",
      scope: { kind: "dashboard", dashboardId },
    });
    token = link.token;
    wallLinkId = link.wallLink.id;
  });

  // Seeded and removed per test group: what outlives its spec leaks into others.
  test.afterAll(async ({ request }) => {
    if (wallLinkId) await orpc(request, "triage", "revokeWallLink", { id: wallLinkId });
    if (dashboardId) await orpc(request, "dashboards", "deleteDashboard", { id: dashboardId });
    wallLinkId = "";
    dashboardId = "";
  });

  for (const width of [320, 390]) {
    test(`panels are as tall as their content at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/dashboards/${dashboardId}`, { timeout: NAV });
      await expect(page.getByText(runbook)).toBeVisible({ timeout: NAV });
      const heightOf = async (id: string) => {
        const box = await page.locator(`[data-panel-id=${id}]`).boundingBox();
        return box?.height ?? 0;
      };
      expect(await heightOf("text")).toBeLessThan(110);
      await expect.poll(() => heightOf("stat")).toBeLessThan(200);
      expect(await heightOf("chart")).toBeGreaterThan(200);
      expect(await overflow({ page })).toBeLessThanOrEqual(1);

      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(page.getByText(/use a wider screen/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Add", exact: true })).toHaveText("Add");
      expect(await overflow({ page })).toBeLessThanOrEqual(1);
    });
  }

  test("asks before unsaved changes are lost inside the app", async ({ page }) => {
    await page.goto(`/dashboards/${dashboardId}?edit=1`, { timeout: NAV });
    await expect(page.getByText(runbook)).toBeVisible({ timeout: NAV });
    await page.getByRole("button", { name: "Panel menu" }).first().click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await page.getByRole("link", { name: "Dashboards", exact: true }).first().click();
    await expect(page.getByText("Discard changes?")).toBeVisible();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page).toHaveURL(new RegExp(dashboardId));
  });

  test("a chart on a TV wall is as wide as its panel", async ({ browser }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1920, height: 1080 },
    });
    try {
      const page = await context.newPage();
      await page.goto(`/triage/wall#${token}`, { timeout: NAV });
      const panel = page.locator("[data-panel-id=chart]");
      const plot = panel.locator("svg[viewBox]").first();
      await expect(plot).toBeVisible({ timeout: NAV });
      const [outer, inner] = [await panel.boundingBox(), await plot.boundingBox()];
      expect((inner?.x ?? 0) + (inner?.width ?? 0)).toBeLessThanOrEqual(
        (outer?.x ?? 0) + (outer?.width ?? 0) + 1,
      );
    } finally {
      await context.close();
    }
  });

  test("the wall and the public page work on a phone without signing in", async ({ browser }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 390, height: 844 },
    });
    try {
      const page = await context.newPage();
      await page.goto(`/triage/wall#${token}`, { timeout: NAV });
      await expect(page.getByText(runbook)).toBeVisible({ timeout: NAV });
      const box = await page.locator("[data-panel-id=text]").boundingBox();
      expect(box?.height ?? 0).toBeLessThan(110);
      expect(await overflow({ page })).toBeLessThanOrEqual(1);

      // A visitor who may not read the data is told so, never "No data".
      await page.goto(`/dashboards/public/${dashboardId}`, { timeout: NAV });
      await expect(page.getByText(runbook)).toBeVisible({ timeout: NAV });
      await expect(page.getByText("No access").first()).toBeVisible();
      await expect(page.getByText("No data")).toHaveCount(0);
      await expect(page.getByText(/not installed/)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
