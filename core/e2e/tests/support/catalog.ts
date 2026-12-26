import { expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { listOf } from "./lists";

const NAV = 30_000;

/**
 * Create a system through the full-page "New system" editor, starting from
 * the page header's "New system" link (the one create entry point). The page
 * must already show that link (the Systems page). Saving returns to the
 * Systems management mode (`?configure=1&created=<id>`), where the new row
 * is listed.
 */
export async function createSystemViaEditor({
  page,
  name,
  description,
}: {
  page: Page;
  name: string;
  description?: string;
}): Promise<void> {
  await page.getByRole("link", { name: "New system", exact: true }).click();
  const editor = page.getByRole("main");
  await expect(editor.getByRole("heading", { name: "New system" })).toBeVisible({
    timeout: NAV,
  });
  await editor.locator("#system-name").fill(name);
  if (description !== undefined) {
    await editor.locator("#system-description").fill(description);
  }
  await editor.getByRole("button", { name: "Create system" }).click();
  // Generous: the create round-trip plus the list refetch, under parallel
  // workers against the one shared backend.
  await expect(page).toHaveURL(/\/systems\?configure=1&created=/, { timeout: NAV });
  await expect(listOf(page).getByText(name, { exact: true })).toBeVisible({
    timeout: NAV,
  });
}
