import {
  test,
  expect,
  type Locator,
  type Page,
} from "@checkstack/test-utils-frontend/playwright";

/**
 * A section tab of the settings page ("Queue"). The section tabs are the first
 * tablist on the page; scoping to it keeps the locator from colliding with the
 * job-state sub-tabs or the "Queue" column-header sort button in the Queue
 * runtime data table.
 */
const infraTab = (page: Page, name: string): Locator =>
  page
    .getByRole("tablist", { name: "Tabs" })
    .first()
    .getByRole("tab", { name, exact: true });

/** A job-state choice of the Queue section (a segmented control, not tabs). */
const jobState = (page: Page, name: string) =>
  page
    .getByRole("radiogroup", { name: "Job state" })
    .getByRole("radio", { name, exact: true });

/**
 * Queue admin area E2E.
 *
 * `core/queue-frontend` owns Settings > Queue and cache
 * (`/settings/queue-and-cache`, `queueRoutes.routes.settings`; the old
 * infrastructure URL redirects). Queue is the first section, so it is the
 * default active tab.
 *
 * The section stacks two parts (see `QueueAndCachePage`):
 *  - `QueueStatusCard` and `JobsCard`: one state, the counts, at most one
 *    notice, and the jobs by state.
 *  - `QueueConfigTab`: provider selection + tuning guidance.
 *
 * These tests assert only structure that is deterministic on a fresh, empty DB
 * with the default in-memory queue. They never assert volatile job counts or
 * timing. On a fresh boot the platform self-registers recurring system jobs, so
 * the Scheduled listing is POPULATED (not empty) while Running / Failed have
 * no jobs and surface their empty-states — this matches the runtime behavior
 * the sibling `infrastructure.empty.spec.ts` already relies on.
 *
 * Empty-state variant (`*.empty.spec.ts`): the suite boots the backend ONCE and
 * runs all specs against a shared, non-empty DB in parallel. The "no active jobs
 * / no recent failures" assertions here depend on a PRISTINE runtime — other
 * specs' activity would enqueue background jobs and break them — so this file is
 * scheduled in the `empty-state` project, which runs first on a pristine DB
 * BEFORE any data spec triggers jobs. Within this file the tests still share one
 * DB, so they run serially.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;
const CONFIG_ROUTE = "/settings/queue-and-cache";

test.describe("Queue admin area", () => {
  test("opens the Queue section from the infrastructure shell", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });

    // The shell mounted (PageHeader renders the title as a heading).
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // Queue is the default active tab, but click it explicitly so this test
    // does not depend on tab-ordering staying at order 10. The left-nav entry
    // is a plain button whose accessible name is exactly "Queue" (label +
    // icon); `exact` keeps it from matching "Queue
    // settings" headings under substring rules.
    await infraTab(page, "Queue").click();

    // Runtime panel header (CardTitle -> <h3>).
    await expect(
      page.getByRole("heading", { name: "Jobs", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/^Working, /)).toBeVisible();

    // The stats load must succeed, not show the error fallback.
    await expect(
      page.getByText("Could not load the queue status."),
    ).toHaveCount(0);
  });

  test("the runtime panel shows one notice and the counts", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await infraTab(page, "Queue").click();
    await expect(
      page.getByRole("heading", { name: "Jobs", exact: true }),
    ).toBeVisible();

    // The default queue lives in the memory of each server: one notice says so.
    await expect(
      page.getByRole("heading", { name: "Each server has its own queue" }),
    ).toHaveCount(1);

    // Aggregated count tiles (StatTile labels). The labels also name a
    // job state below, so the notes under the numbers are asserted.
    await expect(page.getByText("right now", { exact: true })).toBeVisible();
    await expect(page.getByText("recently", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Failed", { exact: true }).first()).toBeVisible();
  });

  test("the job-state sub-tabs render their listings", async ({ page }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await infraTab(page, "Queue").click();
    await expect(
      page.getByRole("heading", { name: "Jobs", exact: true }),
    ).toBeVisible();

    // Scheduled is the default. The platform registers recurring jobs on boot,
    // so the list has rows, each with what the job does and when it runs next.
    // The soonest come first, so look for one that runs every minute: a weekly
    // job is on a later page.
    await expect(jobState(page, "Scheduled")).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("columnheader", { name: "Name", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Next run" }),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Check that satellites are online" }),
    ).toBeVisible();

    // Nothing runs and nothing failed on a fresh boot.
    await jobState(page, "Running").click();
    await expect(page.getByText("No jobs are running.")).toBeVisible();

    await jobState(page, "Failed").click();
    await expect(page.getByText("No jobs have failed.")).toBeVisible();

    // Finished may or may not have rows depending on boot timing; only
    // assert it is selectable and does not show the error fallback.
    await jobState(page, "Finished").click();
    await expect(page.getByText("Could not load the jobs.")).toHaveCount(0);
  });

  test("the Queue tab also exposes the configuration sub-section", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await infraTab(page, "Queue").click();

    // The Configuration sub-section is stacked below the runtime panel inside
    // the same Queue tab.
    await expect(
      page.getByRole("heading", { name: "Queue settings" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "No changes" }).first(),
    ).toBeVisible();

    // The tips are closed until asked for.
    const advanced = page.getByRole("button", { name: "Advanced" }).last();
    await expect(advanced).toHaveAttribute("aria-expanded", "false");
  });

  test("the failed jobs fit a tablet and a phone without scrolling sideways", async ({
    page,
  }) => {
    const longError =
      "Request to https://hooks.example.com/services/T00000000/B00000000/a-very-long-path failed: connect ECONNREFUSED 10.20.30.40:443";
    await page.route("**/api/queue/v1/listJobs", async (route) => {
      if (!route.request().postData()?.includes("failed")) return route.continue();
      const failed = Array.from({ length: 3 }, (_, index) => ({
        id: `integration-delivery:webhook:0b9c7f0e-${index}`,
        label: "Send a message to Slack",
        name: "integration-delivery",
        state: "failed",
        attempts: 3,
        failedReason: longError,
        enqueuedAt: "2026-12-01T10:00:00.000Z",
        startedAt: "2026-12-01T10:04:58.000Z",
        finishedAt: "2026-12-01T10:05:00.000Z",
      }));
      // The wire format of the API marks which strings are dates.
      const meta = failed.flatMap((_, index) =>
        ["enqueuedAt", "startedAt", "finishedAt"].map((field) => [1, "items", index, field]),
      );
      await route.fulfill({
        json: { json: { items: failed, total: failed.length, hasMore: false }, meta },
      });
    });
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
      if (width === 768) {
        await jobState(page, "Failed").click();
      } else {
        // On a phone the choice is a list instead of a row of buttons.
        await page.getByRole("combobox", { name: "Job state" }).click();
        await page.getByRole("option", { name: "Failed", exact: true }).click();
      }
      await expect(page.getByText(/ECONNREFUSED/).first()).toBeVisible({ timeout: NAV_TIMEOUT });
      const tooWide = await page.evaluate(() =>
        [...document.querySelectorAll("#section-queue *")]
          .filter(
            (el) =>
              el.scrollWidth > el.clientWidth + 1 &&
              /auto|scroll/.test(getComputedStyle(el).overflowX) &&
              el.querySelector("table, [role=table], [role=list]"),
          )
          .map((el) => `${el.tagName} ${el.scrollWidth} > ${el.clientWidth}`),
      );
      expect(tooWide, `${width}px`).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        `${width}px page`,
      ).toBeLessThanOrEqual(1);
    }
  });
});
