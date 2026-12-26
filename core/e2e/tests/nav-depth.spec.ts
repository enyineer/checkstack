import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Navigation depth guard (settings mode).
 *
 * Under `/settings` the app sidebar is REPLACED by the settings nav, so a page
 * shows at most TWO persistent navigation columns (the sidebar and, on an
 * editor with three or more sections, its section index) and at most ONE tab
 * row in the page body. Persistent navigation containers carry
 * `data-nav-column` (see `scripts/nav-columns-tagged.test.ts`).
 *
 * Visits every settings page (discovered from the settings nav, i.e. the
 * registry filtered for the admin), every tab of each page, and the editor
 * sub-routes, at 1440x900 and 1920x1080.
 */

test.describe.configure({ mode: "serial" });

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

const MAX_NAV_COLUMNS = 2;
const MAX_TABLISTS = 1;
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

/** Editor sub-routes (static ids where an entity is not needed to mount the layout). */
const EDITOR_ROUTES = [
  "/settings/access/role/new",
  `/settings/access/role/${MISSING_ID}`,
  "/settings/telemetry/source/new",
  `/settings/telemetry/source/${MISSING_ID}`,
  "/settings/gitops/provider/new",
  `/settings/gitops/provider/${MISSING_ID}`,
  "/settings/announcements/new",
  `/settings/announcements/${MISSING_ID}/edit`,
  "/settings/integrations/provider/webhook/new",
  "/settings/secrets/backend/setup",
  "/settings/sign-in/strategy/credential",
  "/settings/notification-routing/channel/email",
] as const;

interface Measure {
  columns: string[];
  tablists: number;
}

/** The visible navigation columns and body tab rows right now. */
async function sampleNav(page: Page): Promise<Measure> {
  const columns = await page
    .locator("[data-nav-column]:visible")
    .evaluateAll((elements) =>
      elements.map(
        (element) =>
          (element instanceof HTMLElement
            ? element.dataset.navColumn
            : undefined) ?? "",
      ),
    );
  const tablists = await page
    .locator('#main-content [role="tablist"]:visible')
    .count();
  return { columns, tablists };
}

/**
 * The worst case of a short window: editors and tabs mount after their
 * queries resolve, so the first frame alone proves nothing.
 */
async function measure(page: Page): Promise<Measure> {
  let worst: Measure = { columns: [], tablists: 0 };
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = await sampleNav(page);
    worst = {
      columns:
        now.columns.length > worst.columns.length ? now.columns : worst.columns,
      tablists: Math.max(worst.tablists, now.tablists),
    };
    await page.waitForTimeout(250);
  }
  return worst;
}

async function expectShallow(page: Page, where: string): Promise<void> {
  const { columns, tablists } = await measure(page);
  expect(
    columns.length,
    `${where}: nav columns ${JSON.stringify(columns)}`,
  ).toBeLessThanOrEqual(MAX_NAV_COLUMNS);
  expect(tablists, `${where}: tab rows in the page body`).toBeLessThanOrEqual(
    MAX_TABLISTS,
  );
}

async function openSettings(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.locator("#main-content").waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle").catch(() => {});
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test("every settings page and tab shows at most two nav columns and one tab row", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await openSettings(page, "/settings");
      const nav = page.getByRole("navigation", { name: "Settings sections" });
      await nav.waitFor({ state: "visible" });
      const hrefs = await nav
        .getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
      expect(hrefs.length, "settings pages discovered").toBeGreaterThan(5);

      for (const href of hrefs) {
        await openSettings(page, href);
        await expectShallow(page, href);
        const tabs = page.locator('#main-content [role="tab"]');
        const count = await tabs.count();
        for (let index = 0; index < count; index++) {
          const tab = tabs.nth(index);
          if (!(await tab.isVisible())) continue;
          const text = await tab.textContent();
          const label = text?.trim() ?? String(index);
          await tab.click();
          await expectShallow(page, `${href} > ${label}`);
        }
      }
    });

    test("every settings editor sub-route shows at most two nav columns", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      for (const route of EDITOR_ROUTES) {
        await openSettings(page, route);
        await expectShallow(page, route);
      }
    });

    test("the sidebar is the settings nav under /settings and Back to app leaves it", async ({
      page,
    }) => {
      await openSettings(page, "/systems");
      await openSettings(page, "/settings/access");
      // The settings nav must be on screen BEFORE asserting what is absent: a
      // page that is still booting (a hard load under a loaded run) has no
      // "Main" nav either, so the absence alone proves nothing.
      await expect(
        page.getByRole("navigation", { name: "Settings sections" }),
      ).toBeVisible({ timeout: 45_000 });
      await expect(
        page.getByRole("navigation", { name: "Main", exact: true }),
      ).toHaveCount(0);
      const back = page.getByRole("link", { name: "Back to app" });
      await expect(back).toBeVisible();
      await back.click();
      await expect(page).toHaveURL(/\/systems$/);
      await expect(
        page.getByRole("navigation", { name: "Main", exact: true }),
      ).toBeVisible();
    });
  });
}
