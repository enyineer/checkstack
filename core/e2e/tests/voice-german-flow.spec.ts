import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * A call flow in German: the builder starts the alert call in German, saves it
 * and lists it with its language, on a desktop and on a narrow phone.
 *
 * The speech library offers the German voice on a card of its own.
 *
 * Boot-once, data-isolated: the flow name is namespaced.
 */
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const FLOW_NAME = `Alarmanruf ${NS}`;
const NAV = 30_000;

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({ page, name }: { page: Page; name: string }) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

for (const [size, viewport] of [
  ["desktop", { width: 1440, height: 1000 }],
  ["mobile", { width: 360, height: 800 }],
] as const) {
  test(`offers the German voice in the speech library (${size})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/settings/voice/speech", {
      waitUntil: "domcontentloaded",
    });
    const card = page.getByTestId(/^entry-.*kokoro-german$/);
    await expect(card).toContainText("Kokoro (German)", { timeout: NAV });
    await card.getByRole("button", { name: "Details", exact: true }).click();
    await expect(card).toContainText("does not say whose recordings");
    await expect(card).toContainText("Speaks German only");
    const dir = process.env.SHOTS_DIR;
    if (dir)
      await card.screenshot({ path: `${dir}/german-library-card-${size}.png` });
  });

  test(`creates a German call flow (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/settings/voice/builder/new", {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "New call flow", level: 1 }),
    ).toBeVisible({ timeout: NAV });

    await page.getByRole("combobox", { name: "Start with" }).click();
    await page
      .getByRole("option", { name: "Alarmanruf (alert call in German)" })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Language" }),
    ).toContainText("German");
    await expect(page.getByText(/Drücken Sie die 1/).first()).toBeVisible();
    await expect(page.getByText("No problems found.")).toBeVisible();
    await page.locator("#vc-name").fill(`${FLOW_NAME} ${size}`);
    // The "no German voice" notice depends on the server: a voice installed by
    // another spec, or an eSpeak on the machine, speaks German.
    if (process.env.SHOTS_DIR)
      await page
        .getByTestId("language-voice-missing")
        .waitFor({ timeout: 10_000 })
        .catch(() => {});
    await shot({ page, name: `german-builder-${size}` });

    await page.getByRole("button", { name: "Create call flow" }).click();
    await expect(page).toHaveURL(/\/settings\/voice\/flows$/, { timeout: NAV });
    await expect(
      page.getByRole("link", { name: `${FLOW_NAME} ${size}`, exact: true }),
    ).toBeVisible({ timeout: NAV });
    await shot({ page, name: `german-flow-list-${size}` });
  });
}
