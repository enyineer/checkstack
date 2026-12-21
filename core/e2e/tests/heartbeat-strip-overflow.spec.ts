import { test, expect, seedOncePerWorker } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

/**
 * Layout guard: a system overview's heartbeat strips must stay inside the
 * health-checks card at every width (the sparkline once spilled over the
 * percentage and axis labels on a phone and beside the open Assistant panel).
 */
const NAV_TIMEOUT = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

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

async function assertStripsInsideCard({ page }: { page: Page }): Promise<void> {
  const card = page.getByTestId("system-checks-card");
  await expect(card).toBeVisible({ timeout: NAV_TIMEOUT });
  const strips: Locator = card.getByTestId("heartbeat-strip");
  await expect(strips.first()).toBeVisible({ timeout: NAV_TIMEOUT });
  const cardBox = await card.boundingBox();
  expect(cardBox).not.toBeNull();
  const count = await strips.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index++) {
    const box = await strips.nth(index).boundingBox();
    expect(box, `strip ${index} has a box`).not.toBeNull();
    // 1px of sub-pixel tolerance.
    expect(box!.x).toBeGreaterThanOrEqual(cardBox!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
  }
  // Nothing may force the document wider than the viewport either.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("heartbeat strip layout", () => {
  let systemId = "";

  // Seed once per worker: `fullyParallel` re-runs beforeAll per test in the same
  // process, where the module-level NS (and so every name) is unchanged.
  const seedOnce = seedOncePerWorker();
  test.beforeAll(async ({ request }) => {
    await seedOnce(async () => {
      const system = await orpc<{ id: string }>(request, "catalog", "createSystem", {
        name: `Strip layout ${NS}`,
      });
      systemId = system.id;
      for (const name of ["alpha", "a-much-longer-check-name-that-has-to-truncate"]) {
        await orpc(request, "healthcheck", "createAndAssign", {
          configuration: {
            name: `${name} ${NS}`,
            strategyId: "healthcheck-tcp.tcp",
            config: { host: "127.0.0.1", port: 1, timeout: 1000 },
            intervalSeconds: 60,
            collectors: [],
          },
          systemId,
          enabled: true,
        });
      }
    });
  });

  test("strips stay inside the card on a phone (390x844)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/systems/${systemId}`, { timeout: NAV_TIMEOUT });
    await assertStripsInsideCard({ page });
  });

  test("strips stay inside the card on desktop with the Assistant open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/systems/${systemId}`, { timeout: NAV_TIMEOUT });
    await assertStripsInsideCard({ page });
    const toggle = page.getByRole("button", { name: "Assistant", exact: true });
    if (await toggle.isVisible()) {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await assertStripsInsideCard({ page });
    }
  });
});
