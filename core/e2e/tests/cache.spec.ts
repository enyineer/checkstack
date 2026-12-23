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
 * config-dependent assertions (instance-scope banner, in-memory warning) hold
 * because no spec mutates the default in-memory cache provider.
 *
 * The cache plugin contributes NO routes of its own: it registers a "Cache"
 * section into the Settings > Queue and cache page (by page id), served
 * at `/settings/queue-and-cache`. The page renders a left vertical nav of tab
 * buttons; "Cache" has `order: 20`, so it is not the default-selected tab and
 * must be clicked to reveal its body.
 *
 * The Cache tab stacks two sections: a read-only Runtime panel (live stats +
 * a key listing) and a Configuration panel (provider selection). The active
 * provider is the in-memory cache, which is instance-scoped, so the
 * instance-scope banner and the in-memory warning are both present.
 *
 * These tests cover only deterministic structure (headings, always-present
 * controls, idle/active states). They do NOT assert volatile metric values.
 * The plugin exposes no clear/flush/purge control, so none is exercised.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;

/**
 * Open Settings > Queue and cache on the Cache section. The tab
 * bar is a column of plain `<button>`s labelled by the contributing plugin;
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

    // The cache plugin contributes a section tab labelled "Cache".
    await expect(
      page
        .getByRole("tablist", { name: "Tabs" })
        .first()
        .getByRole("tab", { name: "Cache", exact: true }),
    ).toBeVisible();
  });

  test("Cache tab renders the runtime panel with stat tiles", async ({
    page,
  }) => {
    await gotoCacheTab(page);

    // The Runtime card heading.
    await expect(
      page.getByRole("heading", { name: "Cache runtime" }),
    ).toBeVisible();

    // The four always-present stat tiles (labels are static; their values are
    // volatile and intentionally not asserted).
    await expect(page.getByText("Keys", { exact: true })).toBeVisible();
    await expect(page.getByText("Memory", { exact: true })).toBeVisible();
    await expect(page.getByText("Hits", { exact: true })).toBeVisible();
    await expect(page.getByText("Hit rate", { exact: true })).toBeVisible();

    // The default in-memory backend is instance-scoped, so the scope banner
    // for the Cache subject is shown.
    await expect(
      page.getByText("These numbers are from one server", { exact: true }),
    ).toBeVisible();
  });

  test("Cache runtime offers Biggest/Newest entry views with an idle state", async ({
    page,
  }) => {
    await gotoCacheTab(page);

    // The entry listing exposes two sort sub-tabs. "Biggest" is the default
    // (the panel seeds sortBy to "biggest").
    const sort = page.getByRole("radiogroup", { name: "Sort entries" });
    const biggestTab = sort.getByRole("radio", { name: "Biggest" });
    const newestTab = sort.getByRole("radio", { name: "Newest" });
    await expect(biggestTab).toBeVisible();
    await expect(newestTab).toBeVisible();

    // The listing settles into a deterministic state: either real entries (a
    // Key/Size/TTL table - the cache is usually already warm from boot-time
    // activity) or an idle note (empty, or an unsupported-listing backend).
    // Accept either so the test does not depend on cache population timing.
    const idle = page.getByText(/No cache entries\.|Listing not supported/);
    const entriesHeader = page.getByRole("columnheader", { name: "Key" });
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

    // The Configuration card heading and its static info card.
    await expect(
      page.getByRole("heading", { name: "Cache configuration" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Cache usage" }),
    ).toBeVisible();

    // The default in-memory backend surfaces its warning alert.
    await expect(
      page.getByText("Per-instance cache: single instance only", { exact: true }),
    ).toBeVisible();

    // The always-present save control. Admin has manage access, so it is
    // enabled (label is "Save configuration" when idle).
    const save = page.getByRole("button", { name: "Save configuration" });
    await expect(save).toBeVisible();
    await expect(save).toBeEnabled();
  });
});
