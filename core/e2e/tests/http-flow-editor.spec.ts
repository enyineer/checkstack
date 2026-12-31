import {
  test,
  expect,
  type Page,
} from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Locator } from "@playwright/test";
import { startFlowTarget, type FlowTarget } from "./support/http-flow-target";

/**
 * The HTTP flow step editor in the health check editor: build a two-step flow
 * (log in, then an authorized call that uses the token), bring the password in
 * with "Insert secret", run Test now, read each step's result on its card,
 * run up to a step, and save. The target is a tiny local API, so the test
 * proves the secret and the extracted token really reach the second request.
 *
 * Data-isolated: the check and the secret are namespaced; nothing global is
 * asserted. Set SHOTS_DIR to also write screenshots.
 */
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1440, height: 1000 }, colorScheme: "light" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
const CHECK_NAME = `E2E HTTP flow ${NS}`;
const SECRET_NAME = `flow_password_${NS.replaceAll("-", "_")}`;
const SECRET_ENV = SECRET_NAME.toUpperCase();
const PASSWORD = `pw-${crypto.randomUUID()}`;
const TOKEN = `tok-${crypto.randomUUID()}`;

let target: FlowTarget;
let savedId = "";

/**
 * Write a screenshot when SHOTS_DIR is set. Desktop shots are full page; a phone
 * shot is the real viewport (a full-page stitch repeats the sticky header and
 * save bar in the middle of the page).
 */
async function shot({
  page,
  name,
  viewport = false,
}: {
  page: Page;
  name: string;
  viewport?: boolean;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  // Let a sliding drawer or sheet settle.
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: !viewport });
}

/**
 * Scroll an element into view and check nothing sticky (the app bar, the save
 * bar, a sheet) covers its middle: the element under that point must be the
 * element itself or inside it.
 */
async function expectNotCovered({ locator, what }: { locator: Locator; what: string }): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const covered = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + Math.min(box.height / 2, 12));
    return !top || !(element === top || element.contains(top));
  });
  expect(covered, `${what} is covered by a sticky bar`).toBe(false);
}

async function orpc<T = Record<string, unknown>>(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown,
): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, { data: { json: input } });
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${await res.text().catch(() => "")}`,
  ).toBeTruthy();
  const body = (await res.json()) as { json?: T };
  return (body.json ?? body) as T;
}

/** The card of a step, by its name. */
function stepCard(page: Page, name: string): Locator {
  return page.locator("[data-action-id]").filter({ hasText: name });
}

/** Open a step's editor (the card header button, not the drag or move buttons). */
async function openStep(page: Page, name: string): Promise<Locator> {
  await stepCard(page, name).getByRole("button", { expanded: false }).first().click();
  const panel = page.getByTestId("step-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText(name);
  return panel;
}

test.beforeAll(async ({ request }) => {
  target = await startFlowTarget({ user: "monitor", password: PASSWORD, token: TOKEN });
  await orpc(request, "secrets", "createSecret", {
    name: SECRET_NAME,
    value: PASSWORD,
    description: "E2E HTTP flow password",
  });
});

test.afterAll(async () => {
  await target.stop();
});

test("build a two-step flow, test it, run up to a step and save", async ({ page, request }) => {
  await page.goto("/health-checks/new", { timeout: NAV });
  await page.getByRole("radio", { name: /Website or API/ }).click({ timeout: NAV });
  await page.getByRole("button", { name: /^Remove / }).click();
  await page.getByLabel("Name").fill(CHECK_NAME);
  await page.getByRole("button", { name: /^Add (another )?check item$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Multi-step HTTP request/ }).click();

  // Empty state: the first step comes from a picker with a blank request.
  await expect(page.getByText("This flow has no steps yet.")).toBeVisible({ timeout: NAV });
  await shot({ page, name: "http-flow-1-empty-desktop" });
  await page.getByRole("button", { name: "Add the first step" }).click();
  await page.getByRole("option", { name: /Blank request/ }).click();

  // Step 1: log in.
  let panel = page.getByTestId("step-panel");
  await expect(panel).toBeVisible();
  await panel.getByLabel("Name").fill("Log in");
  await panel.getByRole("combobox", { name: "Method" }).click();
  await page.getByRole("option", { name: "POST", exact: true }).click();
  await panel.getByLabel("URL", { exact: true }).fill(`${target.baseUrl}/login`);
  await panel.getByRole("radio", { name: "JSON", exact: true }).click();
  await panel.getByLabel("Request body").fill('{"user":"monitor","password":""}');
  // Put the caret between the quotes of the password and insert the secret there.
  await panel.getByLabel("Request body").evaluate((element) => {
    const area = element as HTMLTextAreaElement;
    const at = area.value.lastIndexOf('""') + 1;
    area.focus();
    area.setSelectionRange(at, at);
  });
  await panel.getByRole("button", { name: "Insert variable" }).click();
  await page.getByRole("option", { name: SECRET_NAME }).click();
  await expect(panel.getByLabel("Request body")).toHaveValue(
    `{"user":"monitor","password":"\${{ env.${SECRET_ENV} }}"}`,
  );
  await panel.getByRole("tab", { name: /Extract/ }).click();
  await panel.getByRole("button", { name: "Add extract" }).click();
  await panel.getByLabel("Extract 1 expression").fill("$.token");
  await panel.getByLabel("Extract 1 variable name").fill("token");
  // A token is masked by default; the toggle says so.
  await expect(panel.getByRole("switch", { name: "Mask the value" })).toHaveAttribute("aria-checked", "true");
  await panel.getByRole("button", { name: "Close editor" }).click();

  // Step 2: the authorized call, with the token typed through completion.
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByRole("option", { name: /Blank request/ }).click();
  panel = page.getByTestId("step-panel");
  await panel.getByLabel("Name").fill("Who am I");
  await panel.getByLabel("URL", { exact: true }).fill(`${target.baseUrl}/api/me`);
  await panel.getByRole("button", { name: "Add header" }).click();
  await panel.getByLabel("Header 1 name").fill("Authorization");
  const headerValue = panel.getByRole("combobox", { name: "Header 1 value" });
  await headerValue.click();
  await headerValue.pressSequentially("Bearer ${{ steps.log");
  await page.getByRole("button", { name: /steps\.log_in\.token/ }).first().click();
  await expect(headerValue).toHaveValue("Bearer ${{ steps.log_in.token }}");
  await panel.getByRole("tab", { name: /Assertions/ }).click();
  await panel.getByRole("button", { name: "Add rule" }).click();
  // The new rule reads "Status code is ..."; the expected value is 200.
  await panel.getByPlaceholder("number").fill("200");
  await shot({ page, name: "http-flow-2-filled-desktop" });
  await panel.getByRole("button", { name: "Close editor" }).click();

  // Cards read like requests; secrets are listed read only under Advanced.
  await expect(stepCard(page, "Log in")).toContainText("POST /login");
  await expect(stepCard(page, "Who am I")).toContainText("GET /api/me");
  await page.getByRole("button", { name: /^Advanced/ }).last().click();
  await expect(page.getByText(`\${{ env.${SECRET_ENV} }}`).first()).toBeVisible();

  // Test now: both steps pass and the second request carried the extracted token.
  await page.getByRole("button", { name: "Test flow" }).click();
  await expect(stepCard(page, "Log in").locator("[data-step-badge]")).toHaveAttribute("data-step-badge", "passed", {
    timeout: NAV,
  });
  await expect(stepCard(page, "Who am I").locator("[data-step-badge]")).toHaveAttribute("data-step-badge", "passed");
  expect(target.requests.find((seen) => seen.path === "/login")?.body).toContain(PASSWORD);
  expect(target.requests.find((seen) => seen.path === "/api/me")?.authorization).toBe(`Bearer ${TOKEN}`);
  await shot({ page, name: "http-flow-3-test-results-desktop" });

  // A badge opens the step's masked request and response.
  await stepCard(page, "Log in").locator("[data-step-badge]").click();
  const drawer = page.getByTestId("http-step-result");
  await expect(drawer).toContainText("200");
  await expect(drawer).not.toContainText(TOKEN);
  await expect(drawer).not.toContainText(PASSWORD);
  await shot({ page, name: "http-flow-4-step-result-desktop" });
  await page.keyboard.press("Escape");

  // Run up to the first step: the second is not sent.
  const meCalls = target.requests.filter((seen) => seen.path === "/api/me").length;
  await stepCard(page, "Log in").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Run up to this step" }).click();
  await expect(stepCard(page, "Who am I").locator("[data-step-badge]")).toHaveAttribute("data-step-badge", "notRun", {
    timeout: NAV,
  });
  expect(target.requests.filter((seen) => seen.path === "/api/me").length).toBe(meCalls);

  // Save: the stored flow is plain JSON with readable ids and the secret mapped, never its value.
  await page.getByRole("button", { name: "Create health check" }).click();
  await expect(page).toHaveURL(/\/health-checks\/[0-9a-f-]{36}$/, { timeout: NAV });
  const id = page.url().split("/").pop() as string;
  savedId = id;
  const saved = await orpc<{
    collectors?: Array<{ collectorId: string; config: { steps: Array<{ id: string; name: string; url: string }>; secretEnv?: Record<string, string> } }>;
  }>(request, "healthcheck", "getConfiguration", { id });
  const flow = saved.collectors?.find((entry) => entry.collectorId === "healthcheck-http.flow");
  expect(flow?.config.steps.map((step) => step.id)).toEqual(["log_in", "who_am_i"]);
  expect(flow?.config.secretEnv).toEqual({ [SECRET_ENV]: `\${{ secrets.${SECRET_NAME} }}` });
  expect(JSON.stringify(saved)).not.toContain(PASSWORD);

  // Reopened, the editor shows the saved steps.
  await page.reload();
  await expect(stepCard(page, "Log in")).toContainText("POST /login", { timeout: NAV });
  await expect(stepCard(page, "Who am I")).toContainText("GET /api/me");
});

test("a problem across steps blocks Save and shows on the card, with the form's own values completing", async ({ page }) => {
  await page.goto("/health-checks/new", { timeout: NAV });
  await page.getByRole("radio", { name: /Website or API/ }).click({ timeout: NAV });
  await page.getByRole("button", { name: /^Remove / }).click();
  await page.getByLabel("Name").fill(`${CHECK_NAME} blocked`);
  await page.getByRole("button", { name: /^Add (another )?check item$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Multi-step HTTP request/ }).click();
  await page.getByRole("button", { name: "Add the first step" }).click();
  await page.getByRole("option", { name: /Blank request/ }).click();
  const panel = page.getByTestId("step-panel");
  await panel.getByLabel("URL", { exact: true }).fill(`${target.baseUrl}/x/\${{ steps.later.token }}`);

  // Only this editor can see the reference to a step that does not run before: Save still refuses.
  await page.getByRole("button", { name: "Create health check" }).click();
  await page.waitForTimeout(1000);
  expect(page.url()).toContain("/health-checks/new");
  await panel.getByRole("button", { name: "Close editor" }).click();
  await expect(stepCard(page, "New request")).toContainText("does not run before this step", { timeout: NAV });

  // Typing {{ offers the form's own template values (check.*, system.*, environment.* once a system is picked).
  await openStep(page, "New request");
  const url = panel.getByRole("combobox", { name: "URL" });
  await url.fill("");
  await url.pressSequentially("{{ ");
  await expect(page.getByText("check.name", { exact: true })).toBeVisible();
});

test("on a phone the cards stack, move with buttons and edit in a bottom sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/health-checks/${savedId}`, { timeout: NAV });
  await expect(stepCard(page, "Log in")).toContainText("POST /login", { timeout: NAV });

  // Reordering needs no drag: the card's menu moves a step.
  await stepCard(page, "Who am I").getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Move up" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Move down" })).toBeHidden();
  await page.keyboard.press("Escape");
  const boxes = await Promise.all(
    ["Log in", "Who am I"].map((name) => stepCard(page, name).boundingBox()),
  );
  expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height - 1);
  expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(390);
  // Every header control stays inside its card, and the name keeps room.
  for (const name of ["Log in", "Who am I"]) {
    const card = (await stepCard(page, name).boundingBox())!;
    for (const button of await stepCard(page, name).getByRole("button").all()) {
      const box = await button.boundingBox();
      if (!box) continue;
      expect(box.x + box.width, `${name}: a button sticks out of its card`).toBeLessThanOrEqual(card.x + card.width + 1);
    }
    await expect(stepCard(page, name).getByText(name, { exact: true })).toBeVisible();
  }
  await shot({ page, name: "http-flow-5-filled-mobile", viewport: true });

  await page.getByRole("button", { name: "Test flow" }).click();
  await expect(stepCard(page, "Who am I").locator("[data-step-badge]")).toHaveAttribute("data-step-badge", "passed", {
    timeout: NAV,
  });
  await shot({ page, name: "http-flow-6-test-results-mobile", viewport: true });

  // Scrolling to any control never leaves it under the app bar or the save bar.
  await expectNotCovered({ locator: page.getByRole("heading", { level: 1 }), what: "the page title" });
  await expectNotCovered({ locator: page.getByRole("button", { name: "Test flow" }), what: "Test flow" });
  await expectNotCovered({ locator: stepCard(page, "Who am I"), what: "the last step card" });
  await expectNotCovered({ locator: page.getByRole("button", { name: "Add step" }), what: "Add step" });
  await expectNotCovered({ locator: page.getByRole("button", { name: /^Add (another )?check item$/ }), what: "Add check item" });
  await shot({ page, name: "http-flow-5b-scrolled-mobile", viewport: true });
  // The very last control of the page can be reached above the save bar.
  await page.evaluate(() => {
    const scroller = document.querySelector("main") ?? document.scrollingElement;
    scroller?.scrollTo({ top: scroller.scrollHeight });
    window.scrollTo({ top: document.body.scrollHeight });
  });
  const lastToggle = page.getByRole("button", { name: /^(Collapse|Expand)$/ }).last();
  await expectNotCovered({ locator: lastToggle, what: "the last section's Collapse button" });

  const panel = await openStep(page, "Who am I");
  await expect(panel).toHaveAttribute("data-presentation", "sheet");
  // The sheet sits above the save bar: its close button is the topmost element at its center.
  await expectNotCovered({ locator: panel.getByRole("button", { name: "Close editor" }), what: "the sheet's close button" });
  await panel.getByRole("tab", { name: /Assertions/ }).click();
  await expect(panel.getByRole("button", { name: "Add rule" })).toBeVisible();
  await shot({ page, name: "http-flow-7-step-sheet-mobile", viewport: true });
  // No horizontal scrolling of the page.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
