import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * The guided tour on narrow screens (phone and tablet).
 *
 * Two bugs this pins:
 *  1. The tour covered the page. It was a modal sheet on a phone (a backdrop
 *     over everything) and a 380px column beside the sidebar on a tablet. It
 *     is now a NON-modal bottom dock: opaque, no backdrop, at most half the
 *     viewport, and the page behind stays visible and usable.
 *  2. "Show me where" showed nothing. Chapter steps anchor on sidebar entries;
 *     on a phone the sidebar is a closed drawer, and on any narrow screen a
 *     group can be folded, so the anchor had no box. The shell now reveals the
 *     entry (opens the drawer, unfolds the group), and a step whose element is
 *     nowhere says "This is on another page." instead of staying silent.
 *
 * The "catalog.systems" chapter has a step ("Use groups") anchored on a
 * sidebar CHILD entry, the entry that is folded away or inside the drawer.
 */

test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;
const CHAPTER_URL = "/?panel=tour&chapter=catalog.systems";
const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 820, height: 1180 },
] as const;

const dock = (page: Page) => page.getByTestId("right-panel-dock");
const groupsStep = (page: Page) =>
  page.locator("li", { hasText: "Use groups" });

/** Runs in the page: removes (now and as they render) every child-entry anchor. */
function stripNavRouteAnchors(): void {
  // Playwright serializes this function alone, so the helper must live inside it.
  // eslint-disable-next-line unicorn/consistent-function-scoping
  const strip = (): void => {
    for (const element of document.querySelectorAll<HTMLElement>(
      "[data-tour^='nav:route:']",
    )) {
      delete element.dataset.tour;
    }
  };
  strip();
  new MutationObserver(strip).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-tour"],
  });
}

async function openTour(page: Page): Promise<void> {
  await page.goto(CHAPTER_URL);
  await expect(dock(page)).toBeVisible({ timeout: NAV_TIMEOUT });
  await expect(groupsStep(page)).toBeVisible({ timeout: NAV_TIMEOUT });
}

for (const viewport of VIEWPORTS) {
  test.describe(`tour at ${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("is a non-modal dock that leaves the page visible and usable", async ({
      page,
    }) => {
      await openTour(page);

      // At most half the viewport, anchored to the bottom edge.
      const box = await dock(page).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeLessThanOrEqual(viewport.height * 0.5);
      expect(box!.y + box!.height).toBeCloseTo(viewport.height, 0);

      // No modal: no dialog, no backdrop, the page is neither inert nor aria-hidden.
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const modal = await page.evaluate(() => ({
        pointerEvents: getComputedStyle(document.body).pointerEvents,
        mainHidden: document
          .querySelector("main")
          ?.closest("[aria-hidden='true']") !== null,
        overlays: document.querySelectorAll("[data-state][class*='bg-black']")
          .length,
      }));
      expect(modal.pointerEvents).not.toBe("none");
      expect(modal.mainHidden).toBe(false);
      expect(modal.overlays).toBe(0);

      // The top of the page is not under the dock: a click lands on the page.
      const target = await page.evaluate(() => {
        const main = document.querySelector("main");
        const rect = main?.getBoundingClientRect();
        const x = Math.round((rect?.left ?? 0) + (rect?.width ?? 0) / 2);
        const y = 120;
        const hit = document.elementFromPoint(x, y);
        return {
          inMain: hit !== null && main?.contains(hit) === true,
          inDock:
            hit?.closest("[data-testid='right-panel-dock']") !== null &&
            hit !== null,
        };
      });
      expect(target.inMain).toBe(true);
      expect(target.inDock).toBe(false);

      // Escape closes the tour.
      await page.keyboard.press("Escape");
      await expect(dock(page)).toHaveCount(0);
    });

    test("collapses to one row and expands again", async ({ page }) => {
      await openTour(page);
      const expanded = (await dock(page).boundingBox())!;
      await page.getByTestId("right-panel-dock-toggle").click();
      await expect(dock(page)).toHaveAttribute("data-collapsed", "true");
      await expect(page.getByTestId("tour-collapsed-row")).toBeVisible();
      const folded = (await dock(page).boundingBox())!;
      expect(folded.height).toBeLessThan(expanded.height / 2);
      expect(folded.height).toBeLessThan(120);
      await page.getByTestId("tour-collapsed-row").click();
      await expect(dock(page)).toHaveAttribute("data-collapsed", "false");
      await expect(groupsStep(page)).toBeVisible();
    });

    test("Show me where rings the sidebar entry, above whatever shows it, and the page stays reachable", async ({
      page,
    }) => {
      await openTour(page);
      await groupsStep(page)
        .getByRole("button", { name: "Show me where" })
        .click();

      const ring = page.getByTestId("tour-highlight");
      await expect(ring).toBeVisible({ timeout: 10_000 });
      // Wait for a drawer slide-in to settle before measuring: poll until the
      // ring's centre sits on a tour anchor instead of guessing a duration.
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const rect = document
                .querySelector("[data-testid='tour-highlight']")
                ?.getBoundingClientRect();
              if (!rect) return false;
              const element = document.elementFromPoint(
                rect.left + rect.width / 2,
                rect.top + rect.height / 2,
              );
              return Boolean(element?.closest("[data-tour]"));
            }),
          { timeout: 5000 },
        )
        .toBe(true);

      // The drawer slides in and the ring follows it: wait until the ring is
      // fully on screen (a slow machine otherwise samples it mid-slide).
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const rect = document
                .querySelector("[data-testid='tour-highlight']")
                ?.getBoundingClientRect();
              return Boolean(
                rect &&
                  rect.top >= 0 &&
                  rect.bottom <= window.innerHeight &&
                  rect.left >= 0 &&
                  rect.right <= window.innerWidth,
              );
            }),
          { timeout: 5000 },
        )
        .toBe(true);

      // The dock folded away so it does not cover what it points at.
      await expect(dock(page)).toHaveAttribute("data-collapsed", "true");

      const hit = await page.evaluate(() => {
        const ringElement = document.querySelector(
          "[data-testid='tour-highlight']",
        );
        const rect = ringElement?.getBoundingClientRect();
        if (!rect) return { found: false };
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const element = document.elementFromPoint(x, y);
        const anchored = element?.closest("[data-tour]");
        return {
          found: true,
          anchor: (anchored instanceof HTMLElement ? anchored.dataset.tour : undefined) ?? null,
          rect: {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            viewportHeight: window.innerHeight,
            viewportWidth: window.innerWidth,
          },
          inViewport:
            rect.top >= 0 &&
            rect.bottom <= window.innerHeight &&
            rect.left >= 0 &&
            rect.right <= window.innerWidth,
          // Nothing of the dock (or a backdrop) is on top of the ring's target.
          coveredByDock:
            element?.closest("[data-testid='right-panel-dock']") !== null &&
            element !== null,
        };
      });
      expect(hit.found).toBe(true);
      expect(hit.anchor).toMatch(/^nav:route:/);
      expect(hit.inViewport, `ring rect: ${JSON.stringify(hit.rect)}`).toBe(true);
      expect(hit.coveredByDock).toBe(false);

      // Pressing the ringed entry is the answer: the highlight ends.
      await page.locator(`[data-tour="${hit.anchor}"]:visible`).first().click();
      await expect(ring).toHaveCount(0);
    });

    test("closing the navigation drawer clears the highlight (phone)", async ({
      page,
    }) => {
      test.skip(viewport.width >= 768, "the sidebar is a drawer on a phone only");
      await openTour(page);
      await groupsStep(page)
        .getByRole("button", { name: "Show me where" })
        .click();
      await expect(page.getByTestId("tour-highlight")).toBeVisible({
        timeout: 10_000,
      });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("tour-highlight")).toHaveCount(0);
      // The tour can be brought back.
      await page.getByTestId("tour-collapsed-row").click();
      await expect(dock(page)).toHaveAttribute("data-collapsed", "false");
    });

    test("an element that is nowhere says so instead of showing nothing", async ({
      page,
    }) => {
      await openTour(page);
      // Take every sidebar child entry's anchor away, as if the entry were not
      // on this page or in the navigation at all.
      await page.evaluate(stripNavRouteAnchors);
      await groupsStep(page)
        .getByRole("button", { name: "Show me where" })
        .click();
      const message = page.getByTestId("tour-anchor-missing");
      await expect(message).toBeVisible({ timeout: 10_000 });
      await expect(message).toContainText("This is on another page.");
      // Readable without scrolling the dock by hand.
      await expect(message).toBeInViewport({ ratio: 1 });
      // The dock opened again so the message is readable, with "Open it" beside.
      await expect(dock(page)).toHaveAttribute("data-collapsed", "false");
      await expect(
        groupsStep(page).getByRole("button", { name: "Open it" }),
      ).toBeVisible();
      await expect(page.getByTestId("tour-highlight")).toHaveCount(0);
    });
  });
}
