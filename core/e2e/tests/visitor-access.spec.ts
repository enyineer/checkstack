import type { Browser } from "@playwright/test";
import { test, expect, type Page } from "@checkstack/test-utils-frontend/playwright";
import { ADMIN_STORAGE_STATE } from "./support/auth";
import { seedPublishedStatusPage } from "./support/status-page-seed";

/**
 * Settings > Teams and access > Visitors tells the truth about what is open
 * without signing in, and "Nothing" closes it: also a published status page.
 *
 * What visitors see is one setting for the whole instance, so this spec runs in
 * the `global-state` project and puts the default back before and after.
 */
test.describe.configure({ mode: "serial" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const TITLE = `Visitor access ${NS}`;
const SLUG = `visitor-access-${NS}`;

async function restoreDefaults({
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
    const response = await admin.request.post("/api/auth/updateCustomRole", {
      data: {
        json: {
          id: "anonymous",
          basePreset: "none",
          addedCapabilities: [],
          removedCapabilities: [],
          extraRules: [
            "dashboards.published.read",
            "statuspage.published.read",
            "triage.wall.read",
          ],
        },
      },
    });
    expect(response.ok(), `restore visitor access: ${await response.text()}`).toBeTruthy();
  } finally {
    await admin.close();
  }
}

test.beforeAll(async ({ browser, baseURL }) => {
  await restoreDefaults({ browser, baseURL });
});
test.afterAll(async ({ browser, baseURL }) => {
  await restoreDefaults({ browser, baseURL });
});

async function openAsVisitor({
  browser,
  baseURL,
}: {
  browser: Browser;
  baseURL: string | undefined;
}): Promise<Page> {
  const context = await browser.newContext({
    ...(baseURL === undefined ? {} : { baseURL }),
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto(`/statuspage/view/${SLUG}`, { timeout: NAV });
  return page;
}

test("Nothing closes a published status page for visitors", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  await seedPublishedStatusPage({
    request,
    title: TITLE,
    slug: SLUG,
    blocks: [{ id: "note", type: "statuspage.text", config: { markdown: "Hello visitors" } }],
  });
  const before = await openAsVisitor({ browser, baseURL });
  await expect(before.getByRole("heading", { name: TITLE })).toBeVisible({ timeout: NAV });
  await before.context().close();

  await page.goto("/settings/access/guests", { timeout: NAV });
  await expect(page.getByRole("radio", { name: /^Published pages only/ })).toBeChecked({
    timeout: NAV,
  });
  await expect(page.getByText("View published status pages")).toBeVisible();

  await page.getByRole("radio", { name: /^Nothing/ }).click();
  await expect(page.getByText(/only people who are signed in can open them/)).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  const review = page.getByRole("dialog");
  await expect(review.getByText("View published status pages")).toBeVisible();
  await review.getByRole("button", { name: "Save changes" }).click();
  await expect(review).toBeHidden();

  const after = await openAsVisitor({ browser, baseURL });
  await expect(after.getByRole("heading", { name: "Sign in to see status pages" })).toBeVisible({
    timeout: NAV,
  });
  await expect(after.getByText(TITLE)).toHaveCount(0);
  await after.getByRole("link", { name: "Sign in" }).click();
  await expect(after).toHaveURL(/\/auth\/login/, { timeout: NAV });
  await after.context().close();

  await page.goto("/settings/access/roles", { timeout: NAV });
  await expect(page.getByText(/they only see the sign-in page/)).toBeVisible({ timeout: NAV });
});
