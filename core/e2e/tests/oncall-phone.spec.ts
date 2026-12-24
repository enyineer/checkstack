import {
  expect,
  seedOncePerWorker,
  test,
} from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

/**
 * On-call on a phone, for somebody who was just woken up: what is alerting, on
 * which step it is, and the button to acknowledge are on the first screen,
 * without scrolling. And a long name is cut inside its card, never wider than
 * the phone (GH-9).
 */
const NAV = 30_000;
const NS = crypto.randomUUID().slice(0, 8);
/** 40 characters without a space: nothing can wrap it. */
const LONG = `Bartholomew-${NS}`.padEnd(40, "x");
const SYSTEM = `checkout-${NS}`;
const PHONES = [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];

test.use({ colorScheme: "light" });

async function orpc<T = Record<string, unknown>>(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown = {},
): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input },
  });
  const text = await res.text();
  expect(res.ok(), `${plugin}.${proc}: HTTP ${res.status()} ${text}`).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

async function expectOnFirstScreen({
  page,
  locator,
  what,
}: {
  page: Page;
  locator: Locator;
  what: string;
}): Promise<void> {
  await expect(locator, what).toBeVisible({ timeout: NAV });
  const box = (await locator.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.y + box.height, `${what} is on the first screen`).toBeLessThanOrEqual(height);
  expect(box.x + box.width, `${what} is not cut on the right`).toBeLessThanOrEqual(width);
}

/** Nothing inside `card` reaches past its edge, and the page does not scroll sideways. */
async function expectNothingWiderThan({
  page,
  card,
}: {
  page: Page;
  card: Locator;
}): Promise<void> {
  await expect(card).toBeVisible({ timeout: NAV });
  const wider = await card.evaluate((element) => {
    const edge = element.getBoundingClientRect().right + 1;
    return [...element.querySelectorAll("li, li *, button, input")]
      .filter((child) => child.getBoundingClientRect().right > edge)
      .map((child) => `${child.tagName} ${child.className}`);
  });
  expect(wider).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    ),
    "the page scrolls sideways",
  ).toBe(false);
}

const step = (kind: "schedule" | "user", id: string) => ({
  timeoutMinutes: 5,
  targets: [{ kind, id }],
  callFlowId: null,
});

const ids = { schedule: "", policy: "", system: "", alert: "" };
const seedOnce = seedOncePerWorker();

test.beforeAll(async ({ request }) => {
  await seedOnce(async () => {
    const person = await orpc<{ userId: string }>(
      request,
      "auth",
      "createCredentialUser",
      {
        name: LONG,
        email: `oncall-phone-${NS}@example.test`,
        password: `Aa1-${crypto.randomUUID()}`,
      },
    );
    const system = await orpc<{ id: string }>(request, "catalog", "createSystem", {
      name: SYSTEM,
    });
    ids.system = system.id;
    const schedule = await orpc<{ id: string }>(request, "oncall", "createSchedule", {
        name: `Rota-${NS}`.padEnd(40, "y"),
        timeZone: "UTC",
        layers: [
          {
            name: "Primary",
            startDate: "2026-01-05",
            handoffTime: "09:00",
            rotationLength: 1,
            rotationUnit: "weeks",
            simultaneous: false,
            participants: [person.userId],
            restrictions: [],
          },
        ],
      });
    ids.schedule = schedule.id;
    const policy = await orpc<{ id: string }>(request, "oncall", "createPolicy", {
        name: `Policy ${NS}`,
        repeatCount: 0,
        levels: [step("schedule", ids.schedule), step("user", person.userId)],
      });
    ids.policy = policy.id;
    await orpc(request, "oncall", "setSystemAttachment", {
      systemId: ids.system,
      scheduleId: ids.schedule,
      policyId: ids.policy,
    });
    const alert = await orpc<{ pageId: string }>(request, "oncall", "pageSystem", {
        systemId: ids.system,
        message: `Checkout is down ${NS}`,
      });
    ids.alert = alert.pageId;
  });
});

for (const size of PHONES) {
  test.describe(`${size.width} px`, () => {
    test.use({ viewport: size });

    test("an on-call alert shows its state, its step and Acknowledge without scrolling", async ({
      page,
    }) => {
      await page.goto(`/oncall/pages/${ids.alert}`);
      await expectOnFirstScreen({
        page,
        what: "the current step",
        locator: page.getByText(/^Step 1 of 2/).first(),
      });
      await expectOnFirstScreen({
        page,
        what: "Acknowledge",
        locator: page.getByRole("button", { name: /^Acknowledge/ }).first(),
      });
    });

    test("the list shows what is open and how to acknowledge it without scrolling", async ({
      page,
    }) => {
      await page.goto("/oncall/pages");
      await expectOnFirstScreen({
        page,
        what: "the first Acknowledge",
        locator: page
          .getByRole("button", { name: /^Acknowledge/ })
          .filter({ visible: true })
          .first(),
      });
    });

    test("a schedule says who is on call now without scrolling", async ({ page }) => {
      await page.goto(`/oncall/schedules/${ids.schedule}`);
      await expectOnFirstScreen({
        page,
        what: "who is on call now",
        locator: page.getByText("On call now:").first(),
      });
    });

    test("long names stay inside their cards in both editors", async ({ page }) => {
      await page.goto(`/oncall/policies/${ids.policy}`);
      const steps = page.getByRole("region", { name: "Steps" });
      await expect(steps.getByText(LONG).first()).toBeVisible({ timeout: NAV });
      await expectNothingWiderThan({ page, card: steps });
      await page.goto(`/oncall/schedules/${ids.schedule}`);
      const layer = page.getByTestId("layer-editor").first();
      await expect(layer.getByText(LONG).first()).toBeVisible({ timeout: NAV });
      await expectNothingWiderThan({ page, card: layer });
      await expectNothingWiderThan({
        page,
        card: page.getByRole("region", { name: "Attached to" }),
      });
    });

    test("the question names the person and the system", async ({ page }) => {
      await page.goto(`/systems/${ids.system}`);
      await page
        .getByRole("button", { name: "Alert the people on call" })
        .first()
        .click({ timeout: NAV });
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: `Alert ${LONG} for ${SYSTEM}?` }),
      ).toBeVisible({ timeout: NAV });
      await expectNothingWiderThan({ page, card: dialog });
      await dialog.getByRole("button", { name: "Cancel" }).click();
    });
  });
}
