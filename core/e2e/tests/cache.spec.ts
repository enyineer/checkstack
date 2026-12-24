import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Cache admin E2E. Drives the real authenticated app (admin session via
 * storageState).
 *
 * Boot-once safe: the backend boots and the DB is reset ONCE, then all
 * `*.spec.ts` run in PARALLEL against that single SHARED, NON-EMPTY DB. This
 * spec is a read-only metrics/config dashboard - it CREATES nothing, so it
 * stays `cache.spec.ts` (runs in the parallel phase). Crucially it never
 * asserts a globally-empty cache: other parallel specs warm the cache, so the
 * entry-listing assertion tolerates BOTH a warm table and an idle/empty note
 * via `.or()`, and no test asserts "no keys" / a specific key count. The
 * config-dependent assertion (the notice about one cache per server) holds
 * because no spec mutates the default in-memory cache provider.
 *
 * The cache plugin contributes NO routes of its own: it registers a "Cache"
 * section into the Settings > Queue and cache page (by page id), served
 * at `/settings/queue-and-cache`. The page renders a left vertical nav of tab
 * buttons; "Cache" has `order: 20`, so it is not the default-selected tab and
 * must be clicked to reveal its body.
 *
 * The Cache tab shows the state of the cache, one notice (the default cache
 * lives in the memory of each server), its settings, and a closed "Advanced"
 * part with the entries.
 *
 * These tests cover only deterministic structure (headings, always-present
 * controls, idle/active states). They do NOT assert volatile metric values.
 * The plugin exposes no clear/flush/purge control, so none is exercised.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;

/**
 * Open Settings > Queue and cache on the Cache section. The tab
 * bar is a column of plain `<button>`s labeled by the contributing plugin;
 * "Cache" is contributed by the cache plugin.
 */
async function gotoCacheTab(page: Page): Promise<void> {
  await page.goto("/settings/queue-and-cache/cache", { timeout: NAV_TIMEOUT });
  await expect(
    page.getByRole("heading", { name: "Queue and cache" }),
  ).toBeVisible({ timeout: NAV_TIMEOUT });
  // The URL selects the Cache section; no tab click needed.
}

test.describe("Cache admin", () => {
  test("Queue and cache page exposes the Cache tab", async ({ page }) => {
    await page.goto("/settings/queue-and-cache", { timeout: NAV_TIMEOUT });

    // PageLayout renders the shell heading.
    await expect(
      page.getByRole("heading", { name: "Queue and cache" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The cache plugin contributes a section tab labeled "Cache".
    await expect(
      page
        .getByRole("tablist", { name: "Tabs" })
        .first()
        .getByRole("tab", { name: "Cache", exact: true }),
    ).toBeVisible();
  });

  test("Cache tab says how the cache is doing", async ({
    page,
  }) => {
    await gotoCacheTab(page);

    await expect(
      page.getByRole("heading", { name: "Cache", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/^Working/)).toBeVisible();

    // Labels are static; the values are volatile and not asserted.
    await expect(page.getByText("Entries", { exact: true })).toBeVisible();
    await expect(page.getByText("Size", { exact: true })).toBeVisible();

    // The default cache lives in the memory of each server: one notice says so.
    await expect(
      page.getByText("Each server has its own cache", { exact: true }),
    ).toHaveCount(1);
  });

  test("Advanced lists the biggest or the newest entries", async ({
    page,
  }) => {
    await gotoCacheTab(page);

    await page.getByRole("button", { name: "Advanced" }).click();

    // The entry listing offers two orders. "Biggest" is the default
    // (the panel seeds sortBy to "biggest").
    const sort = page.getByRole("radiogroup", { name: "Sort entries" });
    const biggestTab = sort.getByRole("radio", { name: "Biggest" });
    const newestTab = sort.getByRole("radio", { name: "Newest" });
    await expect(biggestTab).toBeVisible();
    await expect(newestTab).toBeVisible();

    // The listing settles into a deterministic state: either real entries (a
    // Name/Size/Expires in table - the cache is usually already warm from boot-time
    // activity) or an idle note (empty, or an unsupported-listing backend).
    // Accept either so the test does not depend on cache population timing.
    const idle = page.getByText(/The cache is empty\.|cannot list/);
    const entriesHeader = page.getByRole("columnheader", { name: "Name", exact: true });
    await expect(idle.or(entriesHeader).first()).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    // Switching to "Newest" keeps the listing in a stable, renderable state.
    await newestTab.click();
    await expect(idle.or(entriesHeader).first()).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
  });

  test("Cache tab exposes the configuration panel with a save control", async ({
    page,
  }) => {
    await gotoCacheTab(page);

    await expect(
      page.getByRole("heading", { name: "Cache settings" }),
    ).toBeVisible();

    // The always-present save control. Nothing is edited yet, so it is off and
    // says so.
    const save = page.getByRole("button", { name: "No changes" });
    await expect(save).toBeVisible();
    await expect(save).toBeDisabled();
  });
});
