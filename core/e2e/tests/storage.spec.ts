import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { ADMIN_STORAGE_STATE } from "./support/auth";

/**
 * Authenticated E2E for Settings > Platform > Storage (run as admin).
 *
 * Covers the whole admin flow on the real backend and database: the page shows
 * the default state (small files in Postgres, no large-file storage), an
 * administrator sets up a local folder, runs the connection test, uses it for
 * large files, and the Script packages page reports where its archives live.
 * The S3 setup page is covered with an unreachable endpoint, so the failing
 * step is named instead of a vague error.
 *
 * Data isolation (boot-once model): the folder is a unique temp dir per run and
 * the spec never asserts global usage numbers other specs could change. The
 * selection of the LARGE class is the one shared value it writes, so the spec
 * owns it both ways: it turns the class off before the first test (the default
 * state it asserts must not depend on which spec ran earlier) and again after
 * the last (so it leaves nothing behind either). The voice speech library spec
 * does the same around its air-gapped install.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;
const FOLDER = mkdtempSync(path.join(tmpdir(), "checkstack-e2e-storage-"));

async function turnLargeStorageOff({
  browser,
  baseURL,
}: {
  browser: Browser;
  baseURL: string | undefined;
}): Promise<void> {
  const admin = await browser.newContext({
    storageState: ADMIN_STORAGE_STATE,
    ...(baseURL === undefined ? {} : { baseURL }),
  });
  try {
    const off = await admin.request.post("/api/storage/selectAdapter", {
      data: { json: { sizeClass: "large", adapterId: null } },
    });
    expect(
      off.ok(),
      `turn large-file storage off: ${await off.text()}`,
    ).toBeTruthy();
  } finally {
    await admin.close();
  }
}

test.beforeAll(async ({ browser, baseURL }) => {
  await turnLargeStorageOff({ browser, baseURL });
});
test.afterAll(async ({ browser, baseURL }) => {
  await turnLargeStorageOff({ browser, baseURL });
});

test.describe("Storage settings", () => {
  test("shows small files in Postgres and no large-file storage by default", async ({
    page,
  }) => {
    await page.goto("/settings/storage", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Storage", level: 1 }),
    ).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    const small = page.getByTestId("class-small");
    await expect(
      small.getByRole("heading", { name: "Small files" }),
    ).toBeVisible();
    await expect(small.getByText("Ready")).toBeVisible();
    await expect(small.getByLabel("Adapter for the small class")).toContainText(
      "Postgres",
    );

    const large = page.getByTestId("class-large");
    await expect(
      large.getByText("No large-file storage is configured").first(),
    ).toBeVisible();
    await expect(large.getByText("Not configured")).toBeVisible();

    // The library lists every installed adapter, each with what it needs.
    for (const name of ["Postgres", "Local folder", "S3-compatible storage"]) {
      await expect(
        page.getByRole("heading", { name, exact: true }).first(),
      ).toBeVisible();
    }
  });

  test("does not offer Postgres for large files and explains why", async ({
    page,
  }) => {
    await page.goto("/settings/storage", { timeout: NAV_TIMEOUT });
    const large = page.getByTestId("class-large");
    await large.getByLabel("Adapter for the large class").click();
    await expect(
      page.getByRole("option", { name: /Local folder/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("option", { name: /S3-compatible/ }),
    ).toBeVisible();
    await expect(page.getByRole("option", { name: /^Postgres/ })).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await expect(
      large.getByText("Postgres holds small files only"),
    ).toBeVisible();
  });

  test("sets up a local folder, runs the connection test and uses it for large files", async ({
    page,
  }) => {
    await page.goto("/settings/storage/adapter/storage-local.local", {
      timeout: NAV_TIMEOUT,
    });
    await expect(
      page.getByRole("heading", { name: "Local folder", level: 1 }),
    ).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    await page.getByLabel("Folder").fill(FOLDER);

    // The test uses the unsaved form values and names every step.
    await page.getByRole("button", { name: "Run test" }).click();
    const steps = page.getByRole("list", { name: "Connection test steps" });
    await expect(steps).toBeVisible({ timeout: NAV_TIMEOUT });
    for (const step of [
      "Connect",
      "Write a probe file",
      "Read it back",
      "Compare the bytes",
      "Delete the probe file",
      "Instance marker",
    ]) {
      await expect(steps.getByText(step, { exact: true })).toBeVisible();
    }
    await expect(
      page
        .getByText(/Wrote, read back, verified and deleted a probe object/)
        .first(),
    ).toBeVisible();

    await page.getByRole("button", { name: /^Save/ }).first().click();
    await expect(page.getByText("Changes saved.")).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    await page.getByRole("button", { name: "Use for large files" }).click();
    // The adapter's own save says the same, so wait for the button to go.
    await expect(page.getByRole("button", { name: "Use for large files" })).toHaveCount(0, {
      timeout: NAV_TIMEOUT,
    });

    await page.goto("/settings/storage", { timeout: NAV_TIMEOUT });
    const large = page.getByTestId("class-large");
    await expect(large.getByText("Ready")).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await expect(large.getByLabel("Adapter for the large class")).toContainText(
      "Local folder",
    );
  });

  test("names the failing step when S3 cannot be reached", async ({ page }) => {
    await page.goto("/settings/storage/adapter/storage-s3.s3", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "S3-compatible storage", level: 1 }),
    ).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await page.getByLabel("Endpoint").fill("http://127.0.0.1:9");
    await page.getByLabel(/^Bucket/).fill("checkstack-e2e");
    await page.getByRole("switch", { name: "Path-style addressing" }).click();
    await page.getByLabel(/^Access key id/).fill("e2e-access-key");
    await page.getByLabel(/^Secret access key/).fill("e2e-secret-key");
    await page.getByRole("button", { name: "Run test" }).click();
    await expect(page.getByText(/The write step failed/).first()).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
  });

  test("the Postgres adapter needs no settings", async ({ page }) => {
    await page.goto("/settings/storage/adapter/storage-postgres.postgres", {
      timeout: NAV_TIMEOUT,
    });
    await expect(page.getByText("Nothing to set up")).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/settings/storage", { timeout: NAV_TIMEOUT });
    await expect(page.getByTestId("class-large")).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("Script packages says where its archives are stored", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });
    await page
      .getByRole("button", { name: "Where archives are stored" })
      .click();
    const summary = page.getByTestId("package-storage-summary");
    await expect(summary).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(summary).toContainText("Postgres");
    await expect(
      page.getByRole("link", { name: "Open storage settings" }),
    ).toBeVisible();
  });
});
