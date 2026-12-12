import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * API reference (`/settings/developer`). The page reads the structured API docs
 * (`api-docs.getOverview` / `searchEndpoints` / `getEndpoint`): an Overview tab
 * (authentication, versioning, errors, plugins) and an Endpoints tab with
 * search, filters, plugin groups and an expandable detail per endpoint.
 *
 * The whole file shares one fresh, admin-only DB, so tests run serially and
 * only the read-only "Try it" path is exercised.
 */
test.describe.configure({ mode: "serial" });

test.describe("API reference", () => {
  test("renders the overview (not blank, not a 404)", async ({ page }) => {
    await page.goto("/settings/developer", { waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).not.toContainText("Route not found");
    await expect(page.getByText("Base URL")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Authorization: Bearer ck_/).first()).toBeVisible();
    await expect(page.getByText("Error codes")).toBeVisible();
  });

  test("endpoints tab searches and expands an endpoint", async ({ page }) => {
    await page.goto("/settings/developer?view=endpoints", { waitUntil: "domcontentloaded" });
    const search = page.getByLabel("Search endpoints");
    await expect(search).toBeVisible({ timeout: 30_000 });
    await search.fill("list systems");

    const row = page.getByRole("button", { name: /listSystems/ }).first();
    await expect(row).toBeVisible();
    await row.click();

    // The detail shows the schema viewer, the request snippets and Try it.
    await expect(page.getByRole("group", { name: "Output", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Try it" })).toBeVisible();
    await expect(page.getByText(/CHECKSTACK_API_KEY/).first()).toBeVisible();
  });

  test("a deep link opens the endpoint", async ({ page }) => {
    await page.goto("/settings/developer?view=endpoints&endpoint=catalog.listSystems", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("/rest/catalog/v1/listSystems").first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test("a read endpoint can be tried with the session", async ({ page }) => {
    await page.goto("/settings/developer?view=endpoints&endpoint=catalog.listSystems", {
      waitUntil: "domcontentloaded",
    });
    await page.getByRole("button", { name: "Send request" }).click({ timeout: 30_000 });
    await expect(page.getByText(/HTTP 200/)).toBeVisible();
  });
});
