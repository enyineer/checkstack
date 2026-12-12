import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext } from "@playwright/test";

/**
 * Home's problem wording (glossary regression).
 *
 * Home, its sidebar badge, the wall and the dashboard's "System health" widget
 * all count or list the same problems as the Problems pages, so they must use
 * the Problems glossary ("problems"), never the old "issues" wording (an
 * "Issues" column, "Critical issues active", "snooze issues"). This spec pins
 * the wording a reader actually sees.
 *
 * Data isolation: the specs SEED their own system (+ an open incident) with a
 * unique suffix, so they are safe under the full parallel suite and never
 * assert global counts. The all-clear capture lives in `home.empty.spec.ts`,
 * which runs on the pristine database.
 */

test.describe.configure({ mode: "serial" });

// Screenshots are captured light-theme at 1440x900.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV_TIMEOUT = 30_000;

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

/** One oRPC call as the signed-in admin (bodies wrapped in `{ json }`). */
async function orpc(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown,
): Promise<Record<string, unknown>> {
  const res = await request.post(`/api/${plugin}/${proc}`, { data: { json: input } });
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${await res.text().catch(() => "")}`,
  ).toBeTruthy();
  const body = (await res.json()) as { json?: Record<string, unknown> };
  return body.json ?? (body as Record<string, unknown>);
}

/** The panel that places the dashboard's "System health" widget on the grid. */
function systemHealthWidgetPanel() {
  return {
    id: "w1",
    type: "dashboards.widget",
    title: "",
    gridPos: { x: 0, y: 0, w: 12, h: 10 },
    queries: [],
    options: { widgetId: "dashboard.system-health" },
  };
}

test.describe("Home problem wording", () => {
  test("Home words what needs attention as problems, never issues", async ({
    page,
    request,
  }) => {
    // A system with an open incident: an immediate problem on Home.
    const system = await orpc(request, "catalog", "createSystem", {
      name: `Home wording ${NS}`,
    });
    await orpc(request, "incident", "createIncident", {
      title: `Home wording incident ${NS}`,
      severity: "major",
      systemIds: [system.id],
    });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Needs attention" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The queue's column uses the Problems glossary, never "Issues".
    await expect(
      page.getByRole("columnheader", { name: "Problems", exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("columnheader", { name: "Issues", exact: true }),
    ).toHaveCount(0);

    // The section under the queue is "Open problems".
    await expect(
      page.getByRole("heading", { name: "Open problems", level: 2 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The seeded system is listed as a problem.
    await expect(
      page.getByText(String(system.name), { exact: true }).first(),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // No part of Home calls these things "Issues".
    await expect(page.locator("body")).not.toContainText("Issues");

    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/home-with-open-problems.png`
        : undefined,
    });
  });

  test("the dashboard System health widget captions its count as problems", async ({
    page,
    request,
  }) => {
    // The incident from the first test is the critical problem the widget
    // counts; place the widget on a fresh global dashboard and open it.
    const dashboard = await orpc(request, "dashboards", "createDashboard", {
      title: `Home wording dashboard ${NS}`,
      panels: [systemHealthWidgetPanel()],
    });

    await page.goto(`/dashboards/${String(dashboard.id)}`);
    await expect(
      page.getByText("Critical problems active"),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page.locator("body")).not.toContainText("Critical issues active");

    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/dashboard-system-health-problems.png`
        : undefined,
    });
  });
});
