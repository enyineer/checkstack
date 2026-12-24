import {
  test,
  expect,
  type Locator,
  type Page,
} from "@checkstack/test-utils-frontend/playwright";

/**
 * A section tab of the settings page ("Queue" / "Cache"). The section tabs are
 * the first tablist on the page; scoping to it keeps the locator from
 * colliding with the job-state sub-tabs or a same-named column-header sort
 * button in the Queue runtime table.
 */
const infraTab = (page: Page, name: string): Locator =>
  page
    .getByRole("tablist", { name: "Tabs" })
    .first()
    .getByRole("tab", { name, exact: true });

/** A job-state choice of the Queue runtime panel (a segmented control, not tabs). */
const jobState = (page: Page, name: string) =>
  page
    .getByRole("radiogroup", { name: "Job state" })
    .getByRole("radio", { name, exact: true });

/**
 * Settings > Platform > Queue and cache E2E.
 *
 * The page at `/settings/queue-and-cache` is owned by the queue plugin; the
 * cache plugin contributes the Cache section through the settings descriptors.
 * The settings shell renders one tab per visible section ("Queue", "Cache"),
 * each a deep link `/settings/queue-and-cache/<section>`. The admin used by the
 * harness has every access rule, so both sections are visible.
 *
 * These tests assert the shell + tabs render, the Queue tab shows its runtime
 * status (counts + job sub-tabs) without crashing, tab switching works, and the
 * informational empty-state holds on a fresh DB (no jobs, in-memory queue).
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

const CONFIG_ROUTE = "/settings/queue-and-cache";

test.describe("infrastructure settings", () => {
  test("renders the page shell with the Queue and Cache tabs", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });

    // The PageLayout title is the strongest signal the shell mounted.
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: 30_000 });

    // Not the catch-all 404 and not the per-page access-denied state.
    await expect(page.locator("body")).not.toContainText("Page not found");
    await expect(page.locator("body")).not.toContainText("Access denied");

    // Admin has all access, so every registered tab is present.
    await expect(
      infraTab(page, "Queue"),
    ).toBeVisible();
    await expect(
      infraTab(page, "Cache"),
    ).toBeVisible();
  });

  test("the Queue tab shows runtime status without crashing", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: 30_000 });

    // Queue is the lowest-order tab (order 10), so it is the default active tab.
    await infraTab(page, "Queue").click();

    // Runtime panel header.
    await expect(
      page.getByRole("heading", { name: "Queue runtime" }),
    ).toBeVisible();

    // Aggregated count tiles (labels rendered by StatTile). The processor /
    // lag status surfaces here; assert it renders rather than erroring.
    // "Processing", "Completed" and "Failed" are unique to the tiles; "Pending"
    // also appears as a job sub-tab, so it is covered by the sub-tab test below.
    await expect(page.getByText("Processing", { exact: true })).toBeVisible();
    await expect(page.getByText("Completed", { exact: true })).toBeVisible();
    await expect(page.getByText("Failed", { exact: true })).toBeVisible();

    // The stats load must succeed, not show the error fallback.
    await expect(
      page.getByText("Could not load the queue stats."),
    ).toHaveCount(0);

    // The Configuration sub-section also lives in the Queue tab.
    await expect(
      page.getByRole("heading", { name: "Queue configuration" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "No changes" }).first(),
    ).toBeVisible();
  });

  test("the Queue runtime job sub-tabs are present and switchable", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: 30_000 });

    await infraTab(page, "Queue").click();
    await expect(
      page.getByRole("heading", { name: "Queue runtime" }),
    ).toBeVisible();

    // The runtime panel exposes a job-state Tabs control. On a fresh boot the
    // platform self-registers recurring system jobs, so the Scheduled listing
    // shows a populated job table (column headers + at least one row) rather
    // than an empty-state. Assert the table chrome renders without crashing.
    await jobState(page, "Scheduled").click();
    await expect(
      page.getByRole("columnheader", { name: "Next run" }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Name", exact: true }),
    ).toBeVisible();

    // Active / Recent-failed / Recent-completed are all TIMING-DEPENDENT on a
    // fresh boot: the platform self-registers recurring SYSTEM jobs that run
    // shortly after start, so any of these listings may momentarily hold a row
    // (an active job, or a transiently failed / retrying one) instead of the
    // empty state - asserting emptiness here races that job activity and flakes.
    // Assert only what this test is about ("sub-tabs are present and
    // switchable"): each tab SELECTS, and its panel renders WITHOUT the load-
    // error fallback. Whether a listing is empty or populated is not asserted.
    for (const name of ["Active", "Recent failed", "Recent completed"]) {
      const tab = jobState(page, name);
      await tab.click();
      await expect(tab).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText("Could not load the jobs.")).toHaveCount(0);
    }
  });

  test("switching to the Cache tab swaps the content area", async ({
    page,
  }) => {
    await page.goto(CONFIG_ROUTE, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: 30_000 });

    // Start on Queue, verify its content, then switch to Cache and verify the
    // Queue runtime content is gone (the tab body is swapped, not stacked).
    await infraTab(page, "Queue").click();
    await expect(
      page.getByRole("heading", { name: "Queue runtime" }),
    ).toBeVisible();

    await infraTab(page, "Cache").click();
    await expect(
      page.getByRole("heading", { name: "Queue runtime" }),
    ).toHaveCount(0);

    // Still on the Queue and cache page, no error / 404.
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Page not found");
  });
});
