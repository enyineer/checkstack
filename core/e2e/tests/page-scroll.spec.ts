import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * The shell's scrolling contract (core/ui `shell-scroll`).
 *
 * - Below `lg` (1024px) the DOCUMENT scrolls: `<main>` does not, the top bar is
 *   pinned by `position: sticky`, the last row clears the bottom inset, the
 *   mobile drawer locks scroll, back/forward restores the position, an editor's
 *   section jump lands below the pinned bar, and a full-height page (the
 *   assistant) fills exactly one screen.
 * - From `lg` up it is today's layout: a fixed frame whose `<main>` scrolls and
 *   a document that never does.
 *
 * Set `SHELL_SCROLL_SHOTS=<dir>` to also write the review screenshots there.
 */

const NAV_TIMEOUT = 30_000;
const SHOTS = process.env.SHELL_SCROLL_SHOTS;

interface ScrollState {
  docScrollTop: number;
  docScrollHeight: number;
  viewportHeight: number;
  mainOverflowY: string;
  mainScrollTop: number;
  mainScrollHeight: number;
  mainClientHeight: number;
}

async function scrollState(page: Page): Promise<ScrollState> {
  return page.evaluate(() => {
    const doc = document.scrollingElement as HTMLElement;
    const main = document.querySelector<HTMLElement>("main#main-content")!;
    return {
      docScrollTop: doc.scrollTop,
      docScrollHeight: doc.scrollHeight,
      viewportHeight: window.innerHeight,
      mainOverflowY: getComputedStyle(main).overflowY,
      mainScrollTop: main.scrollTop,
      mainScrollHeight: main.scrollHeight,
      mainClientHeight: main.clientHeight,
    };
  });
}

async function stateValue<K extends keyof ScrollState>({
  page,
  key,
}: {
  page: Page;
  key: K;
}): Promise<ScrollState[K]> {
  const state = await scrollState(page);
  return state[key];
}

async function barEdge({
  page,
  edge,
}: {
  page: Page;
  edge: "top" | "bottom";
}): Promise<number> {
  const rect = await topBarRect(page);
  return rect[edge];
}

/**
 * Scroll the document by `by` px (clamped to the page) and return where it
 * landed. The page is live: Home re-renders from data, lazy sections swap a
 * skeleton for a shorter body, and the browser's scroll anchoring moves the
 * position when content changes height (450 asked, 601 landed; 400 asked, 290
 * left after a clamp). So the target is re-derived from the page as it is NOW
 * and the scroll re-issued on every poll, until the position equals it.
 */
async function scrollDocumentBy({ page, by }: { page: Page; by: number }): Promise<number> {
  let landed = -1;
  await expect
    .poll(async () => {
      const read = await page.evaluate((offset) => {
        const doc = document.scrollingElement as HTMLElement;
        const expected = Math.min(offset, doc.scrollHeight - window.innerHeight);
        if (doc.scrollTop !== expected) window.scrollTo(0, expected);
        return { top: doc.scrollTop, expected };
      }, by);
      landed = read.top;
      return read.top === read.expected;
    })
    .toBe(true);
  return landed;
}

/**
 * Click an element where it is drawn, without Playwright's scroll-into-view.
 * `locator.click()` scrolls a `position: sticky` element to its in-flow slot
 * first (the top of the page), which is not what a finger does.
 */
async function tap({ page, locator }: { page: Page; locator: Locator }): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("tap target has no box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function topBarRect(page: Page): Promise<{ top: number; bottom: number }> {
  return page.evaluate(() => {
    const rect = document
      .querySelector("[data-shell-topbar]")!
      .getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });
}

async function openTall({ page, route }: { page: Page; route: string }): Promise<void> {
  await page.goto(route, { timeout: NAV_TIMEOUT });
  await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
  await expect(page.getByTestId("shell-end-spacer")).toBeAttached({ timeout: NAV_TIMEOUT });
  // The skeleton of a page is itself just over one screen tall and has no title:
  // wait for the page, then for its rows.
  await expect(page.locator("main h1").first()).toBeVisible({ timeout: NAV_TIMEOUT });
  await expect
    .poll(async () => (await stateValue({ page, key: "docScrollHeight" })), { timeout: NAV_TIMEOUT })
    .toBeGreaterThan(900);
}

async function forceDark(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.classList.remove("light");
    document.documentElement.classList.add("dark");
  });
  await page.waitForTimeout(300);
}

async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const PROFILE = "/settings/profile";
/**
 * A page of the APP sidebar. Under `/settings` the sidebar is the settings nav
 * (a mode of the sidebar with its own "Settings" navigation and a "Back to app"
 * link), so the checks that read the app navigation ("Main", the drawer's
 * Incidents link) must start on an app page. The settings pages keep covering
 * the scroll and bar checks that do not depend on which nav is shown.
 */
const APP_PAGE = "/maintenance";

test.describe("page scrolling below lg (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the document scrolls and <main> does not", async ({ page }) => {
    await openTall({ page, route: PROFILE });
    const before = await scrollState(page);
    expect(before.mainOverflowY).not.toBe("auto");
    expect(before.mainOverflowY).not.toBe("scroll");
    // <main> grew to its content instead of clipping it.
    expect(before.mainScrollHeight).toBe(before.mainClientHeight);
    expect(before.docScrollHeight).toBeGreaterThan(before.viewportHeight);

    const landed = await scrollDocumentBy({ page, by: 400 });
    expect(landed).toBeGreaterThan(0);
    expect((await stateValue({ page, key: "mainScrollTop" }))).toBe(0);
  });

  test("the top bar stays pinned, opaque, while the page scrolls", async ({ page }) => {
    await openTall({ page, route: PROFILE });
    expect(await scrollDocumentBy({ page, by: 700 })).toBeGreaterThan(300);

    const bar = await topBarRect(page);
    expect(bar.top).toBe(0);
    expect(bar.bottom).toBeGreaterThanOrEqual(56);
    const style = await page.evaluate(() => {
      const header = document.querySelector("[data-shell-topbar]")!;
      const css = getComputedStyle(header);
      return { position: css.position, background: css.backgroundColor };
    });
    expect(style.position).toBe("sticky");
    // Opaque: content scrolls under it, so a translucent bar would show through.
    expect(style.background).not.toMatch(/rgba\(.*,\s*0(\.\d+)?\)$/);
    expect(style.background).not.toBe("transparent");
    // The element under the bar's center is the bar, not scrolled content.
    const covered = await page.evaluate(
      () =>
        document
          .elementFromPoint(window.innerWidth / 2, 28)
          ?.closest("[data-shell-topbar]") !== null,
    );
    expect(covered).toBe(true);

    await shot({ page, name: "390x844-profile-scrolled-light" });
  });

  test("the last element is reachable above the bottom inset", async ({ page }) => {
    await openTall({ page, route: PROFILE });
    // The page's content settles while it loads (a skeleton is swapped for the
    // real, differently tall body): scroll to the end again on every read, so the
    // check is made against the end of the page as it is when it is read.
    let spacer = { bottom: 0, height: 0, viewport: 0 };
    await expect
      .poll(async () => {
        spacer = await page.getByTestId("shell-end-spacer").evaluate((el) => {
          window.scrollTo(0, document.scrollingElement!.scrollHeight);
          const rect = el.getBoundingClientRect();
          return { bottom: rect.bottom, height: rect.height, viewport: window.innerHeight };
        });
        return spacer.bottom <= spacer.viewport + 1;
      })
      .toBe(true);
    // The 1rem clearance trails the content and is itself fully on screen.
    expect(spacer.height).toBeGreaterThanOrEqual(16);
  });

  test("back navigation restores the scroll position, a new page starts at the top", async ({
    page,
  }) => {
    // A settings page is naturally tall, so the restore does not depend on
    // injected padding (which a navigation would drop).
    await openTall({ page, route: PROFILE });
    const saved = await scrollDocumentBy({ page, by: 500 });
    expect(saved).toBeGreaterThan(300);

    // Navigate in-app (SPA), through the drawer. Under /settings the drawer is
    // the settings nav; its "Back to app" link leaves for the app.
    await tap({ page, locator: page.getByRole("button", { name: "Open navigation" }) });
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    // Let the slide-in settle: a tap mid-animation lands on the scrim.
    await page.waitForTimeout(600);
    await tap({ page, locator: drawer.getByRole("link", { name: "Back to app" }) });
    await expect(page).not.toHaveURL(/\/settings/, { timeout: NAV_TIMEOUT });
    await expect.poll(async () => (await stateValue({ page, key: "docScrollTop" }))).toBe(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/profile/, { timeout: NAV_TIMEOUT });
    await expect
      .poll(async () => (await stateValue({ page, key: "docScrollTop" })), { timeout: NAV_TIMEOUT })
      .toBe(saved);
  });

  test("the open drawer locks page scroll and the position survives closing it", async ({
    page,
  }) => {
    await openTall({ page, route: PROFILE });
    const locked = await scrollDocumentBy({ page, by: 300 });
    expect(locked).toBeGreaterThan(100);

    await tap({ page, locator: page.getByRole("button", { name: "Open navigation" }) });
    await expect(page.getByRole("dialog")).toBeVisible();
    await shot({ page, name: "390x844-drawer-open-light" });
    await page.mouse.move(195, 420);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(250);
    expect((await stateValue({ page, key: "docScrollTop" }))).toBe(locked);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.waitForTimeout(250);
    expect((await stateValue({ page, key: "docScrollTop" }))).toBe(locked);
    // Scrolling works again after the lock is released.
    await page.mouse.wheel(0, -100);
    await expect
      .poll(async () => (await stateValue({ page, key: "docScrollTop" })))
      .toBeLessThan(locked);
  });

  test("a full-height page (assistant) fills one screen and never scrolls the document", async ({
    page,
  }) => {
    await page.goto("/assistant", { timeout: NAV_TIMEOUT });
    await expect(page.locator("[data-fill-height]")).toBeVisible({ timeout: NAV_TIMEOUT });
    const state = await scrollState(page);
    expect(state.docScrollHeight).toBeLessThanOrEqual(state.viewportHeight + 1);
    // The frame is exactly the viewport minus the pinned bar.
    const frame = await page.evaluate(() => {
      const bar = document.querySelector("[data-shell-topbar]")!.getBoundingClientRect();
      const fill = document.querySelector("[data-fill-height]")!.getBoundingClientRect();
      return { barBottom: bar.bottom, fillTop: fill.top, viewport: window.innerHeight };
    });
    expect(frame.fillTop).toBeGreaterThanOrEqual(frame.barBottom - 1);
    await shot({ page, name: "390x844-assistant-fill-height-light" });
  });

  test("an editor's save bar stays on screen and a section jump lands below the pinned bar", async ({
    page,
  }) => {
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });
    await page
      .getByRole("radio", { name: /Website or API/ })
      .click({ timeout: NAV_TIMEOUT });
    await page.getByRole("button", { name: /^Remove / }).click();
    const save = page.getByRole("button", { name: "Save without running" });
    await expect(save).toBeVisible({ timeout: NAV_TIMEOUT });
    await save.click();
    const blocker = page.getByRole("button", { name: "Enter a name" });
    await expect(blocker).toBeVisible();

    // Sticky save bar: on screen at the top of a long page.
    const barBottom = await save.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(barBottom).toBeLessThanOrEqual(844);
    // Let the smooth section jump finish before the picture.
    await page.waitForTimeout(800);
    await shot({ page, name: "390x844-editor-light" });

    // Scroll away, then jump to the blocker: the target clears the pinned bar.
    await page.evaluate(() => window.scrollTo(0, document.scrollingElement!.scrollHeight));
    await tap({ page, locator: blocker });
    const name = page.getByLabel("Name");
    await expect
      .poll(async () => {
        const { top } = await name.evaluate((el) => el.getBoundingClientRect());
        const bar = await topBarRect(page);
        return top >= bar.bottom - 1;
      }, { timeout: 5000 })
      .toBe(true);
  });

  test("dark theme: home keeps the pinned bar and an opaque surface", async ({ page }) => {
    // Flip the theme class directly: the shared admin's stored theme can be
    // changed by the theme spec running in parallel, and it would win over an
    // OS-level dark emulation. The tokens come from the class, so the pictures
    // are the real dark theme.
    await openTall({ page, route: "/" });
    await forceDark(page);
    await padPage({ page, px: 600 });
    expect(await scrollDocumentBy({ page, by: 450 })).toBeGreaterThan(100);
    expect((await barEdge({ page, edge: "top" }))).toBe(0);
    await shot({ page, name: "390x844-home-scrolled-dark" });
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible();
    await forceDark(page);
    await shot({ page, name: "390x844-incidents-dark" });
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });
    await expect(page.getByRole("radiogroup", { name: "Check type" })).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await forceDark(page);
    await shot({ page, name: "390x844-editor-dark" });
    await tap({ page, locator: page.getByRole("button", { name: "Open navigation" }) });
    await expect(page.getByRole("dialog")).toBeVisible();
    await forceDark(page);
    await shot({ page, name: "390x844-drawer-open-dark" });
  });

  test("light theme screenshots: home scrolled and a list page", async ({ page }) => {
    await openTall({ page, route: "/" });
    // Home's height depends on the shared DB: make sure there is room to scroll.
    await padPage({ page, px: 600 });
    expect(await scrollDocumentBy({ page, by: 450 })).toBeGreaterThan(100);
    await shot({ page, name: "390x844-home-scrolled-light" });
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible();
    await shot({ page, name: "390x844-incidents-light" });
  });
});

/** Add `px` of height to the page (a tall viewport can hold a whole short page). */
async function padPage({ page, px }: { page: Page; px: number }): Promise<void> {
  await expect(page.getByTestId("shell-end-spacer")).toBeAttached({ timeout: NAV_TIMEOUT });
  await page.getByTestId("shell-end-spacer").evaluate((el, height) => {
    const pad = document.createElement("div");
    pad.style.height = `${height}px`;
    el.before(pad);
  }, px);
}

async function sidebarRect(page: Page): Promise<{ top: number; height: number; left: number }> {
  return page.getByRole("navigation", { name: /^Main/ }).evaluate((nav) => {
    const aside = nav.closest("aside")!;
    const rect = aside.getBoundingClientRect();
    return { top: rect.top, height: rect.height, left: rect.left };
  });
}

for (const size of [
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1023, height: 768 },
]) {
  test.describe(`tablet document scrolling (${size.width}x${size.height})`, () => {
    test.use({ viewport: size });

    test("the document scrolls, the top bar and sidebar stay pinned", async ({ page }) => {
      await page.goto(APP_PAGE, { timeout: NAV_TIMEOUT });
      await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
      await padPage({ page, px: 1800 });
      const state = await scrollState(page);
      expect(state.mainOverflowY).not.toBe("auto");
      expect(state.mainScrollHeight).toBe(state.mainClientHeight);

      const landed = await scrollDocumentBy({ page, by: 600 });
      expect(landed).toBeGreaterThan(300);
      expect((await stateValue({ page, key: "mainScrollTop" }))).toBe(0);
      expect((await barEdge({ page, edge: "top" }))).toBe(0);
      // The sidebar sits beside the page, one screen tall, and did not scroll away.
      const sidebar = await sidebarRect(page);
      expect(sidebar.top).toBe(0);
      expect(sidebar.left).toBe(0);
      expect(sidebar.height).toBe(size.height);
      await shot({ page, name: `${size.width}x${size.height}-app-page-scrolled-light` });
    });

    test("the last element clears the bottom, a full-height page fills one screen", async ({ page }) => {
      await page.goto(PROFILE, { timeout: NAV_TIMEOUT });
      await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
      await padPage({ page, px: 1800 });
      await page.evaluate(() => window.scrollTo(0, document.scrollingElement!.scrollHeight));
      const spacer = await page.getByTestId("shell-end-spacer").evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return { bottom: rect.bottom, viewport: window.innerHeight };
      });
      expect(spacer.bottom).toBeLessThanOrEqual(spacer.viewport + 1);

      await page.goto("/assistant", { timeout: NAV_TIMEOUT });
      await expect(page.locator("[data-fill-height]")).toBeVisible({ timeout: NAV_TIMEOUT });
      const fill = await scrollState(page);
      expect(fill.docScrollHeight).toBeLessThanOrEqual(fill.viewportHeight + 1);
    });
  });
}

/** The Home verdict bar's frame (the "Health" section whose title is screen-reader only). */
function verdictFrame(page: Page): Locator {
  return page.getByRole("region", { name: "Health", exact: true }).first();
}

async function verdictTop(page: Page): Promise<number> {
  return verdictFrame(page).evaluate((el) => el.getBoundingClientRect().top);
}

test.describe("tablet home screenshots (820x1180)", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("the Home verdict bar stays pinned below the top bar while the document scrolls", async ({
    page,
  }) => {
    await page.goto("/", { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(verdictFrame(page)).toBeVisible({ timeout: NAV_TIMEOUT });
    const bar = await topBarRect(page);
    // A sticky element pins only within its parent: grow the PARENT of the
    // frame (what a long Home does), not the page after it. Home re-renders
    // (and can swap its skeleton for the real frame) as its data arrives, so
    // the padding is (re)applied and the whole check retried until it holds.
    await expect(async () => {
      await verdictFrame(page).evaluate((el) => {
        // min-height, not padding: a sticky box pins within its parent's
        // CONTENT box, which padding does not extend.
        const parent = el.parentElement!;
        if (!parent.dataset.e2eGrown) {
          parent.style.minHeight = `${parent.getBoundingClientRect().height + 1500}px`;
          parent.dataset.e2eGrown = "1";
        }
      });
      expect(await scrollDocumentBy({ page, by: 600 })).toBeGreaterThan(300);
      const position = await verdictFrame(page).evaluate((el) => getComputedStyle(el).position);
      expect(position).toBe("sticky");
      // Pinned exactly under the (pinned) top bar, not scrolled away and not behind it.
      const top = await verdictTop(page);
      expect(top).toBeGreaterThanOrEqual(bar.bottom - 1);
      expect(top).toBeLessThanOrEqual(bar.bottom + 1);
    }).toPass({ timeout: 20_000 });
    await shot({ page, name: "820x1180-home-verdict-pinned-light" });
  });

  test("home scrolled, light then dark", async ({ page }) => {
    await page.goto("/", { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
    await page.waitForTimeout(1500);
    await padPage({ page, px: 1500 });
    expect(await scrollDocumentBy({ page, by: 500 })).toBeGreaterThan(200);
    await shot({ page, name: "820x1180-home-scrolled-light" });
    await forceDark(page);
    await shot({ page, name: "820x1180-home-scrolled-dark" });
  });
});

test.describe("the top safe-area inset is applied exactly once (390x844, inset 47px)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const INSET = 47;
  const BOTTOM_INSET = 34;

  async function withInsets(page: Page): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: INSET, bottom: BOTTOM_INSET, left: 0, right: 0 },
    });
  }

  test("with no banner, the top bar sits at the inset, not twice below it", async ({ page }) => {
    await withInsets(page);
    await openTall({ page, route: PROFILE });
    expect((await barEdge({ page, edge: "top" }))).toBe(INSET);
    const backdrop = await page.getByTestId("shell-inset-backdrop").evaluate((el) => el.getBoundingClientRect().height);
    expect(backdrop).toBe(INSET);
    // Pinned while scrolling: still at the inset, with the backdrop above it.
    await scrollDocumentBy({ page, by: 500 });
    expect((await barEdge({ page, edge: "top" }))).toBe(INSET);
    // The bar's bottom edge is what sticky sub-headers pin below.
    const offset = await page.evaluate(() =>
      document.querySelector("[data-shell-topbar]")!.getBoundingClientRect().bottom,
    );
    expect(offset).toBe(INSET + 56);
  });

  test("with a banner above the bar, the inset is still applied once", async ({ page }) => {
    await withInsets(page);
    await openTall({ page, route: PROFILE });
    // Stand in for the instance / announcement banner: a 40px strip above the bar.
    await page.evaluate(() => {
      const bar = document.querySelector("[data-shell-topbar]")!;
      const column = bar.parentElement!;
      const banner = document.createElement("div");
      banner.id = "fake-banner";
      banner.style.height = "40px";
      // Banners are children of the shell root, above the sidebar/page row.
      column.parentElement!.parentElement!.insertBefore(banner, column.parentElement!);
    });
    const banner = await page.locator("#fake-banner").evaluate((el) => el.getBoundingClientRect().top);
    // First thing under the notch: the banner, at the inset.
    expect(banner).toBe(INSET);
    expect((await barEdge({ page, edge: "top" }))).toBe(INSET + 40);
    // Once scrolled, the bar pins at the inset (the banner scrolled away).
    await scrollDocumentBy({ page, by: 500 });
    expect((await barEdge({ page, edge: "top" }))).toBe(INSET);
  });

  test("the editor save bar clears the bottom inset", async ({ page }) => {
    await withInsets(page);
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });
    await page
      .getByRole("radio", { name: /Website or API/ })
      .click({ timeout: NAV_TIMEOUT });
    await page.getByRole("button", { name: /^Remove / }).click();
    const save = page.getByRole("button", { name: "Save without running" });
    await expect(save).toBeVisible({ timeout: NAV_TIMEOUT });
    const geometry = await save.evaluate((button) => {
      let node: Element | null = button;
      while (node && getComputedStyle(node).position !== "sticky") node = node.parentElement;
      const rect = node!.getBoundingClientRect();
      const padding = Number.parseFloat(getComputedStyle(node!).paddingBottom);
      return {
        barBottom: rect.bottom,
        buttonBottom: button.getBoundingClientRect().bottom,
        padding,
        viewport: window.innerHeight,
      };
    });
    // The pinned bar reaches the physical bottom edge...
    expect(geometry.barBottom).toBeLessThanOrEqual(geometry.viewport + 1);
    // ...and its padding keeps the button above the gesture bar.
    expect(geometry.padding).toBeGreaterThanOrEqual(BOTTOM_INSET + 8);
    expect(geometry.buttonBottom).toBeLessThanOrEqual(geometry.viewport - BOTTOM_INSET);
  });
});

test.describe("page scrolling on desktop (1440x900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the document never scrolls; <main> scrolls under a fixed top bar", async ({ page }) => {
    await page.goto(PROFILE, { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect
      .poll(async () => (await stateValue({ page, key: "mainScrollHeight" })), { timeout: NAV_TIMEOUT })
      .toBeGreaterThan(900);
    const before = await scrollState(page);
    expect(before.mainOverflowY).toBe("auto");
    expect(before.docScrollHeight).toBeLessThanOrEqual(before.viewportHeight + 1);

    const landed = await page.locator("main#main-content").evaluate((el) => {
      const top = Math.min(400, el.scrollHeight - el.clientHeight);
      el.scrollTo(0, top);
      return top;
    });
    expect(landed).toBeGreaterThan(50);
    // The page's content may still settle after the scroll (a skeleton swapped
    // for the real, shorter section clamps the position): the position must be
    // the landed one, limited by what is reachable NOW.
    await expect
      .poll(async () =>
        page
          .locator("main#main-content")
          .evaluate(
            (el, requested) => el.scrollTop === Math.min(requested, el.scrollHeight - el.clientHeight),
            landed,
          ),
      )
      .toBe(true);
    const after = await scrollState(page);
    expect(after.docScrollTop).toBe(0);
    expect((await barEdge({ page, edge: "top" }))).toBe(0);
    // The top bar is not sticky here: it sits above <main>, outside the scroller.
    const position = await page.evaluate(
      () => getComputedStyle(document.querySelector("[data-shell-topbar]")!).position,
    );
    expect(position).toBe("relative");
  });

  test("the Home verdict bar does not pin at desktop width (main scrolls under a fixed bar)", async ({
    page,
  }) => {
    await page.goto("/", { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(verdictFrame(page)).toBeVisible({ timeout: NAV_TIMEOUT });
    const position = await verdictFrame(page).evaluate((el) => getComputedStyle(el).position);
    expect(position).not.toBe("sticky");
  });

  test("home at desktop width", async ({ page }) => {
    await page.goto("/", { timeout: NAV_TIMEOUT });
    await expect(page.locator("main#main-content")).toBeVisible({ timeout: NAV_TIMEOUT });
    await page.waitForTimeout(1500);
    await shot({ page, name: "1440x900-home-light" });
  });
});
