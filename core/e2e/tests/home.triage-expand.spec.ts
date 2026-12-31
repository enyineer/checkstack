import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

/**
 * Home's "Needs attention" rows on a phone: a row's primary action renders
 * exactly ONCE (never again in the expanded details), and an expanded row
 * closes again - on the chevron and on the card body - and stays as the user
 * left it when a live update replaces the groups data.
 *
 * Data isolation: the spec seeds its own systems (+ open incidents) under a
 * unique suffix and only asserts on its own rows.
 */

test.describe.configure({ mode: "serial" });

test.use({ viewport: { width: 375, height: 812 }, colorScheme: "light" });

const NAV_TIMEOUT = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SHOTS = process.env.SHOTS_DIR;

async function orpc(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown,
): Promise<Record<string, unknown>> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input },
  });
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${await res.text().catch(() => "")}`,
  ).toBeTruthy();
  const body = (await res.json()) as { json?: Record<string, unknown> };
  return body.json ?? (body as Record<string, unknown>);
}

async function seedSystem(
  request: APIRequestContext,
  name: string,
): Promise<void> {
  const system = await orpc(request, "catalog", "createSystem", { name });
  await orpc(request, "incident", "createIncident", {
    title: `${name} incident`,
    severity: "major",
    systemIds: [system.id],
  });
}

/** The phone card of one incident (a system with no other problem is inside it) and its chevron. */
const cardOf = (page: Page, name: string): Locator =>
  page.locator('li[data-row-id^="issue:"]', { hasText: `${name} incident` });
const chevronOf = (card: Locator): Locator =>
  card.getByRole("button", { name: /details of/ });

const expanded = async (chevron: Locator): Promise<boolean> =>
  (await chevron.getAttribute("aria-expanded")) === "true";

test.describe("Home needs-attention rows on a phone", () => {
  const names = [
    `Triage expand A ${NS}`,
    `Triage expand B ${NS}`,
    `Triage expand C ${NS}`,
  ];

  test("an expanded row shows its primary action once and closes again", async ({
    page,
    request,
  }) => {
    for (const name of names) await seedSystem(request, name);
    await page.goto("/");
    const card = cardOf(page, names[0]);
    await expect(card).toBeVisible({ timeout: NAV_TIMEOUT });
    const chevron = chevronOf(card);

    // Normalize to collapsed (auto-expand depends on how many rows exist).
    if (await expanded(chevron)) await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "false");

    // Open on the chevron: one primary action in the row, never two.
    await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "true");
    await expect(
      card.getByRole("link", { name: /^View incident/ }),
    ).toHaveCount(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/expanded-375.png` });

    // Close on the chevron, reopen, close on the card body.
    await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "false");
    await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "true");
    await card
      .getByText("Major")
      .first()
      .click();
    await expect(chevron).toHaveAttribute("aria-expanded", "false");
  });

  test("a row the user closed stays closed when a live update replaces the groups", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const card = cardOf(page, names[1]);
    await expect(card).toBeVisible({ timeout: NAV_TIMEOUT });
    const chevron = chevronOf(card);
    if (!(await expanded(chevron))) await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "true");
    await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "false");

    // A new problem elsewhere pushes a live update: the groups array is replaced.
    const refetched = page.waitForResponse(
      (response) => response.url().includes("/api/triage/v1/getIssues"),
      { timeout: NAV_TIMEOUT },
    );
    await seedSystem(request, `Triage expand D ${NS}`);
    await refetched;
    await expect(cardOf(page, `Triage expand D ${NS}`)).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await expect(chevron).toHaveAttribute("aria-expanded", "false");
    await chevron.click();
    await expect(chevron).toHaveAttribute("aria-expanded", "true");
  });

  test("a row keeps its open or closed state across a failed refetch and the next try", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const card = cardOf(page, names[2]);
    await expect(card).toBeVisible({ timeout: NAV_TIMEOUT });
    const chevron = chevronOf(card);
    // Make the row's state the opposite of what a fresh mount would give it
    // (<= 2 rows start open, more start closed): a reset would then show.
    const startedOpen = await expanded(chevron);
    await chevron.click();
    await expect(chevron).toHaveAttribute(
      "aria-expanded",
      String(!startedOpen),
    );

    // The connection drops: the failed refetch replaces the queue with the
    // "Couldn't check" frame (the queue unmounts). The refetch is triggered by
    // a REAL live update (a new problem elsewhere, seeded over the API, which
    // the page's route does not intercept): the app does not refetch on
    // window focus (`refetchOnWindowFocus: false`), so dispatching a focus /
    // visibilitychange event is a no-op and the frame only ever appeared when
    // some unrelated signal happened to arrive.
    await page.route("**/api/triage/v1/getIssues", (route) => route.abort());
    await seedSystem(request, `Triage expand E ${NS}`);
    await expect(page.getByText("Couldn't check, trying again")).toBeVisible({
      timeout: 60_000,
    });
    await expect(card).toHaveCount(0);

    // The connection returns; the next try brings the queue back as a NEW
    // component.
    await page.unroute("**/api/triage/v1/getIssues");
    await page.getByRole("button", { name: "Try again" }).first().click();
    await expect(card).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(chevronOf(card)).toHaveAttribute(
      "aria-expanded",
      String(!startedOpen),
    );
  });
});
