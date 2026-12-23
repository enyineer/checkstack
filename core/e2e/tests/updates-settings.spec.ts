import { test, expect, type Page } from "@checkstack/test-utils-frontend/playwright";
import { setDarkAndSettle, setLight } from "./support/theme";
import { startUpdatesStub, type UpdatesStub } from "./support/updates-stub";

/**
 * Settings > About this installation > Updates and Settings > Platform > Outbound network.
 *
 * The backend's update check points at a local stub
 * (`tests/support/updates-stub.ts`, wired through `CHECKSTACK_UPDATE_CHECK_URL`
 * in `playwright.config.ts`), so this spec decides exactly which releases the
 * check sees and never reaches GitHub. It drives "Check now" through the UI and
 * asserts the status line, then captures the changed screens (light and dark).
 *
 * Data isolation: this spec only reads/writes the updates + outbound-proxy
 * settings (its own), so it runs in parallel with the other specs.
 */

test.describe.configure({ mode: "serial", timeout: 60_000 });

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV = 30_000;
/** The running release version the e2e backend reports (core/release). */
const RUNNING = "0.149.0";

let stub: UpdatesStub;

test.beforeAll(() => {
  stub = startUpdatesStub();
});

test.afterAll(async () => {
  await stub.stop();
});

async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/**
 * Capture the dark variant, then switch back. Documentation only: switching
 * themes waits for the whole page to repaint, which times out on CI runners
 * and asserts nothing, so it runs only when screenshots are requested.
 */
async function darkShot({ page, name }: { page: Page; name: string }): Promise<void> {
  if (!process.env.SHOTS_DIR) return;
  await setDarkAndSettle(page);
  await shot({ page, name });
  await setLight(page);
}

/** Open the Updates page and run a check, then wait for the section. */
async function openUpdatesAndCheck(page: Page): Promise<void> {
  await page.goto("/settings/about/updates", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Update check" }),
  ).toBeVisible({ timeout: NAV });
  await page.getByRole("button", { name: "Check now" }).click();
}

test("the update check reports an available release and links the release notes", async ({
  page,
}) => {
  stub.setReleases([{ tag: "v999.0.0" }]);

  await openUpdatesAndCheck(page);

  // The status line names the newer release and links to its release notes.
  await expect(page.getByText("v999.0.0 is available").first()).toBeVisible({
    timeout: NAV,
  });
  const releaseNotes = page.getByRole("link", { name: "Release notes" });
  await expect(releaseNotes).toHaveAttribute(
    "href",
    "https://github.com/enyineer/checkstack/releases/tag/v999.0.0",
  );

  // The Updates page links to the outbound proxy page (it has its own page).
  // Scope to the inline cross-link: the sidebar also has an "Outbound network"
  // nav item, so a bare role query would match both.
  await expect(
    page.locator("a.text-link", { hasText: "Outbound network" }),
  ).toBeVisible();

  await shot({ page, name: "updates-settings-available-light" });
  await darkShot({ page, name: "updates-settings-available-dark" });
});

test("the update check reports up to date when the running version is newest", async ({
  page,
}) => {
  stub.setReleases([{ tag: `v${RUNNING}` }]);

  await openUpdatesAndCheck(page);

  await expect(page.getByText("Up to date").first()).toBeVisible({ timeout: NAV });
  await shot({ page, name: "updates-settings-up-to-date-light" });
});

// The bypass list names 127.0.0.1 because the update check of the later tests
// calls the stub on that address: the (unreachable) proxy configured here must
// not sit in front of it.
test("the outbound proxy section configures a proxy", async ({ page }) => {
  await page.goto("/settings/outbound-proxy", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Proxy", exact: true }),
  ).toBeVisible({
    timeout: NAV,
  });

  await page.getByLabel("Proxy URL", { exact: false }).fill("http://proxy.example:3128");
  await page.getByLabel("Bypass proxy for", { exact: false }).fill("localhost, 127.0.0.1, .internal");
  await page.getByRole("button", { name: "Save proxy settings" }).click();

  // Wait for the save to land before reloading (a reload would abort an
  // in-flight mutation and the round-trip assertion would race).
  await expect(page.getByText("Outbound network settings saved")).toBeVisible({
    timeout: NAV,
  });

  // The save round-trips: the non-secret no-proxy list is returned on reload.
  // The proxy URL is write-only and the redacted read cannot say whether one is
  // stored, so the field renders as a plain empty input and never claims a
  // value is stored (a blank field still keeps the stored one on save).
  await page.reload({ waitUntil: "load" });
  await expect(
    page.getByLabel("Bypass proxy for", { exact: false }),
  ).toHaveValue("localhost, 127.0.0.1, .internal", { timeout: NAV });
  const proxyUrl = page.getByLabel("Proxy URL", { exact: false });
  await expect(proxyUrl).toHaveValue("");
  await expect(proxyUrl).toHaveAttribute("placeholder", "http://proxy.internal:3128");
  await expect(
    page.getByText("A value is stored. Leave empty to keep it."),
  ).toHaveCount(0);

  await shot({ page, name: "outbound-proxy-configured-light" });
  await darkShot({ page, name: "outbound-proxy-configured-dark" });
});

test("the About page shows the update-available line", async ({ page }) => {
  stub.setReleases([{ tag: "v999.0.0" }]);
  await openUpdatesAndCheck(page);
  await expect(page.getByText("v999.0.0 is available").first()).toBeVisible({
    timeout: NAV,
  });

  await page.goto("/settings/about", { waitUntil: "load" });
  await expect(page.getByText(/Update available:\s*v999\.0\.0/).first()).toBeVisible({
    timeout: NAV,
  });
  await shot({ page, name: "about-update-available-light" });
});

test("admins receive one notification about the new release", async ({ page }) => {
  // The check in the previous tests already dispatched the v999.0.0
  // notification (once per version).
  await page.goto("/notifications", { waitUntil: "load" });
  await expect(
    page.getByText("Checkstack v999.0.0 is available").first(),
  ).toBeVisible({ timeout: NAV });
  await shot({ page, name: "updates-notification-inbox-light" });
});
