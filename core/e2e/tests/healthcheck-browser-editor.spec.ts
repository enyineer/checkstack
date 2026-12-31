import { readFileSync } from "node:fs";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { listRow } from "./support/lists";

/**
 * Browser check editor: paste a Chrome DevTools Recorder export, review it,
 * bind the password to a secret, and save.
 *
 * This spec does NOT click "Test steps": the e2e backend has no Chromium
 * (browser checks need the `checkstack-browser` image), so the check type
 * reports "Browser checks cannot run on this server" instead. The notice is
 * asserted, and the editor must still let the user import, bind, edit and save.
 * Running a flow in a real browser is covered by the browser plugin's
 * integration lane (`worker.it.test.ts`, `sandbox.it.test.ts`).
 *
 * Boot-once model: the shared DB is non-empty, every entity is namespaced.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SECRET_NAME = `e2e_browser_pw-${NS}`;
const CHECK_NAME = `E2E Browser Flow-${NS}`;
const RECORDING = readFileSync(
  new URL("fixtures/browser-login-recording.json", import.meta.url),
  "utf8",
);

test.describe("browser check editor", () => {
  test("a stored secret exists to bind the recorded password to", async ({ page }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "New secret" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/^Name/).fill(SECRET_NAME);
    await dialog.getByLabel(/^Value/).fill(`pw-${NS}`);
    await dialog.getByRole("button", { name: "Create secret" }).click();
    await expect(dialog).toBeHidden({ timeout: NAV_TIMEOUT });
  });

  test("shows the recording on-ramp first, then imports, binds the secret and saves", async ({
    page,
  }) => {
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });
    await page.getByRole("radio", { name: /Browser flow/ }).click({ timeout: NAV_TIMEOUT });

    // The on-ramp: how to record in Chrome, a drop zone, paste and scratch.
    await expect(page.getByTestId("recording-onramp")).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page.getByText(/Open your site in Chrome/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Start from scratch" })).toBeVisible();

    // Paste the recording.
    await page.getByRole("button", { name: "Paste recording" }).click();
    await page.getByLabel("Recording JSON").fill(RECORDING);
    await page.getByRole("dialog").getByRole("button", { name: "Import" }).click();

    // The review: cleaned steps, a required secret, suggested checks.
    const review = page.getByTestId("import-review");
    await expect(review).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(review.getByTestId("import-steps")).toContainText("Click button 'Sign in'");
    const apply = review.getByTestId("import-apply");
    await expect(apply).toBeDisabled();
    await expect(review.getByText("Choose the secret that holds this value.")).toBeVisible();

    await review.getByRole("button", { name: /^Secret:/ }).click();
    await page.getByRole("option", { name: SECRET_NAME, exact: true }).click();
    await review.getByLabel(/Add check: Check that the page URL/).check();
    await expect(apply).toBeEnabled();
    await apply.click();

    // The steps are cards now.
    const editor = page.getByTestId("browser-steps-editor");
    await expect(editor).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(editor.getByText("Click button 'Sign in'")).toBeVisible();
    await expect(editor.getByText("Type a secret value into field labeled 'Password'")).toBeVisible();

    // A server without a browser says so plainly and does not offer to run it.
    const unavailable = page.getByTestId("browser-unavailable");
    if (await unavailable.isVisible()) {
      await expect(unavailable).toContainText("The check runs once an administrator adds a browser");
      await expect(page.getByRole("button", { name: "Test steps" })).toBeDisabled();
    }

    await page.getByLabel(/^Name/).first().fill(CHECK_NAME);
    await page.getByRole("button", { name: "Create health check" }).click();
    await expect(page).toHaveURL(/\/health-checks\/[0-9a-f-]{36}$/, { timeout: NAV_TIMEOUT });
  });

  test("the saved check reopens with its steps and the password still bound", async ({ page }) => {
    await page.goto("/health-checks", { timeout: NAV_TIMEOUT });
    const row = listRow({ page, text: CHECK_NAME });
    await expect(row).toBeVisible({ timeout: NAV_TIMEOUT });
    await row.getByRole("button", { name: `Edit ${CHECK_NAME}` }).click();

    const editor = page.getByTestId("browser-steps-editor");
    await expect(editor).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(editor.getByText("Go to https://app.example.com/login")).toBeVisible();

    // Open the password step: it reads a secret, never a typed value.
    await editor.getByText("Type a secret value into field labeled 'Password'").click();
    await expect(editor.getByRole("button", { name: `Secret: ${SECRET_NAME}` })).toBeVisible();
    await expect(editor.getByLabel("Name in the steps")).toHaveValue("PASSWORD");
  });
});
