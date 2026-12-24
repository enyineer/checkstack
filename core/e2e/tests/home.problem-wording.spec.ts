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
    // A system with an open MAJOR incident and no other problem: ONE row on
    // Home, the incident's, in the words of the incident.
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
      page.getByRole("heading", { name: "Needs attention", level: 2 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The verdict says it in a sentence ("2 major incidents, 1 system down").
    const verdict = page.getByRole("group", { name: "Health verdict" });
    await expect(verdict).toContainText(/\d+ major incidents?/, { timeout: NAV_TIMEOUT });

    // The queue's column uses the Problems glossary, never "Issues".
    await expect(
      page.getByRole("columnheader", { name: "Problems", exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("columnheader", { name: "Issues", exact: true }),
    ).toHaveCount(0);

    // The incident's row names its severity and the system it affects, and the
    // system has no second row for the same fact.
    const row = page.locator('tr[data-row-id^="issue:"]', {
      hasText: `Home wording incident ${NS}`,
    });
    await expect(row).toContainText("Major", { timeout: NAV_TIMEOUT });
    await expect(row).toContainText(`affects Home wording ${NS}`);
    await expect(page.locator(`[data-system-id="${String(system.id)}"]`)).toHaveCount(0);

    // No part of Home calls these things "Issues".
    await expect(page.locator("body")).not.toContainText("Issues");

    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/home-with-open-problems.png`
        : undefined,
    });
  });

  test("the dashboard System health widget reads a major incident as degraded", async ({
    page,
    request,
  }) => {
    // The major incident from the first test is the problem the widget shows;
    // place the widget on a fresh global dashboard and open it.
    const dashboard = await orpc(request, "dashboards", "createDashboard", {
      title: `Home wording dashboard ${NS}`,
      panels: [systemHealthWidgetPanel()],
    });

    // A global dashboard is listed under Home in EVERY user's sidebar, so it
    // must not outlive this test: other specs read the shared sidebar.
    try {
      await page.goto(`/dashboards/${String(dashboard.id)}`);
      await expect(
        page.getByRole("heading", { name: "System health" }),
      ).toBeVisible({ timeout: NAV_TIMEOUT });
      // The system's row carries its STATUS word ("Degraded"), never "Critical".
      await expect(page.getByText(/^Degraded · \d+ signals?$/).first()).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
      await expect(page.locator("body")).not.toContainText("Critical issues active");

      await page.screenshot({
        path: process.env.SHOTS_DIR
          ? `${process.env.SHOTS_DIR}/dashboard-system-health-problems.png`
          : undefined,
      });
    } finally {
      await orpc(request, "dashboards", "deleteDashboard", {
        id: String(dashboard.id),
      });
    }
  });
});
