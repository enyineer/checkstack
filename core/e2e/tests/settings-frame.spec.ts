import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { createSystemViaEditor } from "./support/catalog";
import { listOf, listRow } from "./support/lists";
import { setDarkAndSettle, setLight } from "./support/theme";

/**
 * What only a real layout can show:
 * - every settings page has one of two widths, and its name fits the sidebar,
 * - the "..." menu of a page header stays beside the main button on a phone,
 * - the save bar of an editor takes at most two rows on a phone,
 * - another address opened in the same tab starts at the top.
 *
 * Changes nothing but its own system. Set SHOTS_DIR to also write pictures.
 */
const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

const SETTINGS = [
  "/settings/profile",
  "/settings/access/roles",
  "/settings/access/guests",
  "/settings/access/checker",
  "/settings/sign-in",
  "/settings/ai-tools",
  "/settings/notifications",
  "/settings/queue-and-cache",
  "/settings/findability",
  "/settings/script-packages",
  "/settings/gitops",
  "/settings/voice",
  "/settings/developer",
  "/settings/about",
];

async function open({ page, to }: { page: Page; to: string }) {
  await page.goto(to, { waitUntil: "domcontentloaded", timeout: NAV });
  await expect(page.locator("main h1").first()).toBeVisible({ timeout: NAV });
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
}

async function shoot({ page, name }: { page: Page; name: string }) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  const width = page.viewportSize()?.width;
  await page.screenshot({ path: `${dir}/${name}-${width}-light.png` });
  if (width !== 1440) return;
  await setDarkAndSettle(page);
  await page.screenshot({ path: `${dir}/${name}-${width}-dark.png` });
  await setLight(page);
}

test("settings pages share two widths, and every name fits the sidebar", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const widths = new Map<number, string[]>();
  for (const to of SETTINGS) {
    await open({ page, to });
    const width = await page
      .locator("main h1")
      .first()
      .evaluate((title) => {
        // The widest box of the page's own content column.
        const boxes = [...(title.closest("main")?.querySelectorAll("section[id^=section-]") ?? [])];
        return Math.round(Math.max(0, ...boxes.map((box) => box.getBoundingClientRect().width)));
      });
    if (width > 0) widths.set(width, [...(widths.get(width) ?? []), to]);
    const cut = await page
      .getByRole("navigation", { name: /settings/i })
      .first()
      .locator("a span")
      .evaluateAll((labels) =>
        labels
          .filter((label) => label.scrollWidth > label.clientWidth && label.clientWidth > 0)
          .map((label) => label.textContent),
      );
    expect(cut, `cut names at ${to}`).toEqual([]);
    await shoot({ page, name: to.slice(1).replaceAll("/", "-") });
  }
  expect([...widths].length, JSON.stringify([...widths])).toBeLessThanOrEqual(2);

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const to of SETTINGS) {
      await open({ page, to });
      expect(
        await page.evaluate(() => {
          const main = document.querySelector("main");
          return main ? main.scrollWidth - main.clientWidth : 0;
        }),
        `${to} at ${width}px`,
      ).toBeLessThanOrEqual(0);
      await shoot({ page, name: to.slice(1).replaceAll("/", "-") });
    }
  }
});

test("on a phone the menu stays beside the button and the save bar stays small", async ({ page }) => {
  const name = `settings-frame-${NS}`;
  await page.goto("/systems?configure=1");
  await createSystemViaEditor({ page, name });
  await page.goto("/systems?configure=1");
  const link = await listRow({ page, text: name }).locator('a[href^="/systems/"]').first().getAttribute("href");
  const systemId = /\/systems\/([^/?]+)/.exec(link ?? "")?.[1];
  expect(systemId).toBeTruthy();
  for (const width of [390, 320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(listOf(page).getByText(name, { exact: true })).toBeVisible();
    await shoot({ page, name: "systems-list" });
  }
  const hub = `/systems/${systemId}`;
  await page.goto(hub);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: NAV });
  await shoot({ page, name: "system-header" });

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(hub);
    const menu = page.locator("main header, main").first().getByRole("button", { name: /more/i }).first();
    await expect(menu).toBeVisible({ timeout: NAV });
    const lines = await menu.evaluate((button) => {
      // The menu's own box is the last child of the row; the buttons are before it.
      let box: Element | null = button;
      while (box && !box.previousElementSibling?.querySelector("button, a")) box = box.parentElement;
      return {
        buttons: box?.previousElementSibling?.getBoundingClientRect().top,
        menu: box?.getBoundingClientRect().top,
      };
    });
    expect(lines.menu).toBeDefined();
    expect(Math.abs((lines.menu ?? 0) - (lines.buttons ?? 0))).toBeLessThan(2);
    await shoot({ page, name: "system-header" });
  }

  const response = await page.request.post("/api/maintenance/createMaintenance", {
    data: {
      json: {
        title: name,
        systemIds: [systemId],
        startAt: new Date(Date.now() + 3_600_000).toISOString(),
        endAt: new Date(Date.now() + 7_200_000).toISOString(),
      },
      meta: [[1, "startAt"], [1, "endAt"]],
    },
  });
  expect(response.ok()).toBeTruthy();
  const created = (await response.json()) as { json: { id: string } };
  await page.setViewportSize({ width: 320, height: 844 });
  await open({ page, to: `/maintenance/${created.json.id}/edit` });
  const bar = page.locator("[data-shell-bottom-bar]");
  await page.locator("main input:visible").first().fill(`${name} changed`);
  await expect(bar.getByRole("button", { name: /^Discard/ })).toBeVisible();
  const buttons = await bar
    .getByRole("button", { name: /^(?:Cancel|Discard|Save)/ })
    .evaluateAll((all) => all.map((button) => button.getBoundingClientRect()).map(({ top, height }) => ({ top, height })));
  expect(buttons).toHaveLength(3);
  expect(new Set(buttons.map(({ top }) => Math.round(top))).size).toBeLessThanOrEqual(2);
  await shoot({ page, name: "editor-save-bar" });
});

test("another address opened in the same tab starts at the top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await open({ page, to: "/settings/profile" });
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await open({ page, to: "/settings/notifications" });
  // Longer than the restoration waits for the page to grow.
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5);
});
