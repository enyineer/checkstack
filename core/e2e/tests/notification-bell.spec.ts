import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { ADMIN_STORAGE_STATE } from "./support/auth";

/**
 * Following a link in the notification bell closes it, on a phone (a full-width
 * sheet over the page) and on a desktop (a popover). Without that, the page
 * changes behind the open bell and nobody sees they moved.
 *
 * One real notification, sent to the admin who follows a system, carries each
 * kind of link the bell draws: the action button, a subject chip, a chip behind
 * "+N more", and "View all notifications".
 *
 * Data-isolated: namespaced systems and notification, no global assertions.
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
const TITLE = `Checkout is slow ${NS}`;
/** Its own words: other specs leave notifications with "View problem" in the same bell. */
const ACTION = `View problem ${NS}`;
const NAMES = [1, 2, 3, 4].map((index) => `Bell ${index} ${NS}`);

async function orpc<T = Record<string, unknown>>({
  request,
  plugin,
  proc,
  input,
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input ?? {} },
  });
  const text = await res.text();
  expect(res.ok(), `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, animations: "disabled" });
}

const systemIds: string[] = [];

test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({
    baseURL,
    storageState: ADMIN_STORAGE_STATE,
  });
  for (const name of NAMES) {
    const system = await orpc<{ id: string }>({
      request,
      plugin: "catalog",
      proc: "createSystem",
      input: { name },
    });
    systemIds.push(system.id);
  }
  const alertTypes = await orpc<Array<{ alertTypeId: string; followableOn: string[] }>>({
    request,
    plugin: "notification",
    proc: "listAlertTypes",
  });
  const alertType = alertTypes.find((entry) => entry.followableOn.includes("catalog.system"));
  expect(alertType, "an alert type that can be followed on a system").toBeTruthy();
  await orpc({
    request,
    plugin: "notification",
    proc: "setFollow",
    input: {
      targetTypeId: "catalog.system",
      resourceKey: systemIds[0],
      setting: { mode: "follow", alertTypeIds: null, minImportance: "info" },
    },
  });
  await orpc({
    request,
    plugin: "notification",
    proc: "notifyFollowers",
    input: {
      alertTypeId: alertType!.alertTypeId,
      about: [{ targetTypeId: "catalog.system", resourceKey: systemIds[0] }],
      title: TITLE,
      body: "Error rate above 20 percent.",
      importance: "warning",
      action: { label: ACTION, url: `/systems/${systemIds[0]}` },
      // Three chips are drawn; the fourth is behind "+1 more".
      subjects: NAMES.map((name, index) => ({
        kind: "catalog.system",
        id: systemIds[index],
        name,
        url: `/systems/${systemIds[index]}`,
      })),
      idempotencyKey: `bell-${NS}`,
    },
  });
  await request.dispose();
});

const viewAll = (page: Page) => page.getByRole("link", { name: "View all notifications" });

async function openBell(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText(TITLE).first()).toBeVisible({ timeout: 30_000 });
}

interface BellLink {
  kind: string;
  follow: (page: Page) => Promise<void>;
  path: () => string;
}

const LINKS: BellLink[] = [
  {
    kind: "action",
    follow: (page) => page.getByRole("link", { name: ACTION }).first().click(),
    path: () => `/systems/${systemIds[0]}`,
  },
  {
    kind: "subject-chip",
    follow: (page) => page.getByRole("link", { name: NAMES[1]! }).first().click(),
    path: () => `/systems/${systemIds[1]}`,
  },
  {
    kind: "overflow-chip",
    follow: async (page) => {
      await page.getByRole("button", { name: "+1 more" }).first().click();
      await page.getByRole("link", { name: NAMES[3]! }).click();
    },
    path: () => `/systems/${systemIds[3]}`,
  },
  {
    kind: "view-all",
    follow: (page) => viewAll(page).click(),
    path: () => "/notifications",
  },
];

for (const [device, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1280, height: 800 }],
] as const) {
  test.describe(`the notification bell on a ${device}`, () => {
    test.use({ viewport });

    for (const link of LINKS) {
      test(`closes after following its ${link.kind} link`, async ({ page }) => {
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await openBell(page);
        if (device === "phone" && link.kind === "action") await shot({ page, name: "phone-bell-open" });
        await link.follow(page);
        await expect(page).toHaveURL((url) => url.pathname === link.path());
        await expect(viewAll(page)).toHaveCount(0);
        await expect(page.getByRole("dialog")).toHaveCount(0);
        // The new page is shown from its top and can be scrolled again.
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        await expect
          .poll(() => page.evaluate(() => getComputedStyle(document.body).overflow))
          .not.toBe("hidden");
        if (device === "phone" && link.kind === "action") {
          await expect(page.getByRole("heading", { name: NAMES[0]! })).toBeVisible();
          await shot({ page, name: "phone-after-tap" });
        }
      });
    }

    test("closes on a link to the page already shown", async ({ page }) => {
      await page.goto(`/systems/${systemIds[0]}`, { waitUntil: "domcontentloaded" });
      await openBell(page);
      await page.getByRole("link", { name: ACTION }).first().click();
      await expect(viewAll(page)).toHaveCount(0);
      await expect(page).toHaveURL((url) => url.pathname === `/systems/${systemIds[0]}`);
    });

    test("closes on the browser's Back", async ({ page }) => {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await openBell(page);
      await viewAll(page).click();
      await expect(page).toHaveURL(/\/notifications$/);
      await openBell(page);
      await page.goBack();
      await expect(viewAll(page)).toHaveCount(0);
    });
  });
}
