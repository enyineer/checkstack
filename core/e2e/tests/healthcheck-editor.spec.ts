import { expect, test } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { startFlowTarget, type FlowTarget } from "./support/http-flow-target";
import { setDarkAndSettle, setLight } from "./support/theme";

/**
 * The health check editor as somebody meets it who knows none of its words:
 * what a new form says, what a failed save says, and that a test and a saved
 * check are one click away. Data-isolated: every name is unique, no global
 * state is asserted, and the one check that runs asks a local target.
 * Set SHOTS_DIR to also write pictures.
 */
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
let target: FlowTarget;

test.beforeAll(async () => {
  target = await startFlowTarget({ user: "monitor", password: "unused", token: "unused" });
});
test.afterAll(async () => {
  await target.stop();
});

/** One state in light, dark and on phones. The state must survive a resize. */
async function shots({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/${name}-desktop.png`, fullPage: true });
  await setDarkAndSettle(page);
  await page.screenshot({ path: `${dir}/${name}-dark.png`, fullPage: true });
  await setLight(page);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${name}-phone-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

async function openNew({ page, type }: { page: Page; type: RegExp }): Promise<void> {
  await page.goto("/health-checks/new", { timeout: NAV });
  await page.getByRole("radio", { name: type }).click({ timeout: NAV });
}

async function post<T>({
  request,
  path,
  input,
}: {
  request: APIRequestContext;
  path: string;
  input: Record<string, unknown>;
}): Promise<T> {
  const response = await request.post(`/api/${path}`, { data: { json: input } });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { json: T }).json;
}

async function createCheck({
  request,
  name,
  strategyId,
  config,
  collectors,
}: {
  request: APIRequestContext;
  name: string;
  strategyId: string;
  config: Record<string, unknown>;
  collectors?: ReadonlyArray<{ id: string; collectorId: string; config: Record<string, unknown> }>;
}): Promise<string> {
  const created = await post<{ id: string }>({
    request,
    path: "healthcheck/createConfiguration",
    input: { name, strategyId, config, intervalSeconds: 3600, ...(collectors ? { collectors } : {}) },
  });
  return created.id;
}

const urlField = (page: Page) => page.getByRole("combobox", { name: /^URL\b/ });
const nameField = (page: Page) => page.getByRole("textbox", { name: /^Name\b/ });
const create = (page: Page) => page.getByRole("button", { name: "Create health check" });

test("a new form explains its choices and warns about nothing", async ({ page }) => {
  await page.goto("/health-checks/new", { timeout: NAV });
  await expect(page.getByText(/^Not sure\? Check a website/)).toBeVisible({ timeout: NAV });
  await shots({ page, name: "new-types" });
  await page.getByRole("radio", { name: /Website or API/ }).click();
  await expect(create(page)).toBeVisible();
  await expect(page.getByText("Choose a system, or it will not run yet.")).toBeHidden();
  await expect(page.getByText("Fix before saving:")).toBeHidden();
  await shots({ page, name: "new-website" });
});

test("a save attempt names the field and puts the cursor in it", async ({ page }) => {
  await openNew({ page, type: /Website or API/ });
  await create(page).click();
  await expect(page.getByText("Enter a URL.", { exact: true })).toBeVisible();
  await expect(urlField(page)).toBeFocused();
  await expect(page.getByRole("button", { name: /Enter a name/ })).toBeVisible();
  await shots({ page, name: "new-website-failed-save" });

  // With the target filled in, the missing system is the last thing to say,
  // and saying it leads to the picker.
  await urlField(page).fill("https://shop.example.com");
  await nameField(page).fill(`Editor warning ${NS}`);
  await page.getByRole("button", { name: "Choose a system, or it will not run yet." }).click();
  await expect(page.getByRole("combobox", { name: "Add a system to this check" })).toBeInViewport();
});

test("the multi-step request is a type of its own and starts with its steps", async ({ page }) => {
  await openNew({ page, type: /Multi-step HTTP request/ });
  await expect(page.getByRole("button", { name: "Add the first step" })).toBeVisible({ timeout: NAV });
  await shots({ page, name: "new-multi-step" });
});

test("a save pressed before the item's form has loaded waits for it", async ({ page }) => {
  // The page loads the item types twice: to build the draft, then for the forms.
  let calls = 0;
  await page.route(/\/api\/healthcheck\/getCollectors/, async (route) => {
    calls++;
    if (calls > 1) await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await openNew({ page, type: /Website or API/ });
  await create(page).click();
  await expect(urlField(page)).toBeFocused();
  await expect(page.getByText("Enter a URL.", { exact: true })).toBeVisible();
});

test("a check that would test nothing asks for an item; a connection is a check", async ({ page }) => {
  await openNew({ page, type: /Website or API/ });
  await page.getByRole("button", { name: /^Remove / }).click();
  await nameField(page).fill(`Nothing to look at ${NS}`);
  const note = page.getByTestId("hc-no-items");
  await expect(note).toContainText("Add what this check should look at, for example");
  await create(page).click();
  await expect(page.getByRole("button", { name: /^Add what this check should look at/ })).toBeVisible();
  expect(page.url()).toContain("/health-checks/new");
  await shots({ page, name: "new-no-items" });

  await openNew({ page, type: /^Port/ });
  const remove = page.getByRole("button", { name: /^Remove / });
  while ((await remove.count()) > 0) await remove.first().click();
  await expect(note).toContainText("This check tests the connection.");
});

test("Test opens the panel and runs, and the save bar stays above it", async ({ page }) => {
  await openNew({ page, type: /Website or API/ });
  await urlField(page).fill(`${target.baseUrl}/api/me`);
  await nameField(page).fill(`Test runs ${NS}`);
  await page.getByRole("button", { name: "Test", exact: true }).click();
  const panel = page.getByRole("region", { name: "Test" });
  // The target answers 401: the answer arrived, and the rule on it decides.
  await expect(panel.getByText(/^Tested from /).first()).toBeVisible({ timeout: NAV });
  await expect.poll(() => target.requests.length).toBeGreaterThan(0);
  const panelTop = (await panel.boundingBox())!.y;
  const save = (await create(page).boundingBox())!;
  expect(save.y + save.height).toBeLessThanOrEqual(panelTop + 1);
  await shots({ page, name: "test-result" });
});

test("the interval presets share one row at 1024 px", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await openNew({ page, type: /Website or API/ });
  const presets = page.getByRole("group", { name: "Common values" }).filter({ hasText: "1 hour" });
  await expect(presets).toBeVisible();
  const tops = await presets
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
  expect(tops).toHaveLength(5);
  expect(new Set(tops.map((top) => Math.round(top))).size).toBe(1);
  await shots({ page, name: "new-where-it-runs" });
});

test("a saved check opens unchanged, pauses without a question, and leads a phone to its settings", async ({
  page,
  request,
}) => {
  // Saved with the required settings only (an old record, or the API).
  const id = await createCheck({
    request,
    name: `Saved ${NS}`,
    strategyId: "healthcheck-http.http",
    config: {},
    collectors: [{ id: "one", collectorId: "healthcheck-http.request", config: { url: `${target.baseUrl}/api/me` } }],
  });
  const system = await post<{ id: string }>({ request, path: "catalog/createSystem", input: { name: `Shop ${NS}` } });
  await post({
    request,
    path: "healthcheck/associateSystem",
    input: { systemId: system.id, body: { configurationId: id, enabled: true } },
  });
  await page.goto(`/health-checks/${id}`, { timeout: NAV });
  const save = page.getByRole("button", { name: "No changes" });
  await expect(save).toBeDisabled({ timeout: NAV });
  await expect(page.getByRole("button", { name: "Discard changes" })).toBeHidden();

  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume" }).first()).toBeVisible();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.getByRole("button", { name: "Resume" }).first().click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await shots({ page, name: "edit-website" });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Latest runs" })).toBeVisible();
  await page.getByRole("button", { name: "Go to section" }).click();
  await page.getByRole("menuitem", { name: "Alerting" }).click();
  await expect(page.locator("#hc-section-alerting")).toBeInViewport();
});

test("browser steps and a cluster address keep their room on a phone", async ({ page, request }) => {
  const id = await createCheck({
    request,
    name: `Steps ${NS}`,
    strategyId: "healthcheck-browser.browser",
    config: {},
    collectors: [
      {
        id: "steps",
        collectorId: "healthcheck-browser.flow",
        config: {
          steps: [
            { id: "open", type: "goto", url: "https://shop.example.com/checkout/payment" },
            { id: "seen", type: "check", matcher: "toHaveTitle", expected: "Thank you for your order" },
          ],
        },
      },
    ],
  });
  await page.goto(`/health-checks/${id}`, { timeout: NAV });
  const editor = page.getByTestId("browser-steps-editor");
  await expect(editor).toBeVisible({ timeout: NAV });
  await shots({ page, name: "edit-browser" });
  await page.setViewportSize({ width: 320, height: 700 });
  for (const card of await editor.locator("[data-action-id]").all()) {
    const box = (await card.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    // The card's name keeps at least a third of the card.
    const heading = (await card.getByText(/shop\.example\.com|Thank you/).first().boundingBox())!;
    expect(heading.width).toBeGreaterThan(box.width / 3);
    // Its menu sits beside the name, not on a line of its own.
    const menu = (await card.getByRole("button", { name: "More actions" }).boundingBox())!;
    expect(menu.y).toBeLessThan(heading.y + heading.height);
  }
});

test("the settings of a Kubernetes check do not squeeze each other", async ({ page }) => {
  await page.goto("/health-checks/new", { timeout: NAV });
  await page.getByRole("button", { name: "More types" }).click({ timeout: NAV });
  await page.getByPlaceholder("Search check types").fill("Kubernetes");
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: /Kubernetes/ })
    .or(dialog.getByRole("radio", { name: /Kubernetes/ }))
    .first()
    .click();
  await expect(create(page)).toBeVisible({ timeout: NAV });
  await shots({ page, name: "new-kubernetes" });
  await page.setViewportSize({ width: 320, height: 700 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
