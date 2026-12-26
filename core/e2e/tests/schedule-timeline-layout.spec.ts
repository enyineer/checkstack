import { test, expect, seedOncePerWorker } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * Layout guard: the schedule timeline's day header must share the grid's width,
 * so the last (partial) day's label is never clipped ("Sat 2" once rendered as
 * "Sat"), and every shift block names its full person and times in `title` and
 * `aria-label` even when the visible text is truncated.
 */
const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

async function orpc<T = Record<string, unknown>>(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown = {},
): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, { data: { json: input } });
  const text = await res.text();
  expect(res.ok(), `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

async function assertHeaderInsideTimeline({ page }: { page: Page }): Promise<void> {
  const content = page.getByTestId("schedule-timeline-content").first();
  await expect(content).toBeVisible({ timeout: NAV });
  const contentBox = (await content.boundingBox())!;
  await expect(content.getByRole("listitem").first()).toBeVisible({ timeout: NAV });
  const labels = content.getByTestId("timeline-day-label");
  const count = await labels.count();
  expect(count).toBeGreaterThanOrEqual(13);
  // The bars end where the box ends: no empty strip on the right (GH-64).
  const lastBar = (await content.getByRole("listitem").last().boundingBox())!;
  const edge = contentBox.x + contentBox.width - (lastBar.x + lastBar.width);
  expect(edge, "the last bar ends at the edge of the box").toBeLessThanOrEqual(14);
  for (let index = 0; index < count; index++) {
    const label = labels.nth(index);
    const box = (await label.boundingBox())!;
    // The label's own text must not be cut by an ancestor either.
    const clipped = await label.evaluate(
      (element) => element.scrollWidth > element.clientWidth + 1,
    );
    expect(clipped, `label ${index} is not clipped`).toBe(false);
    expect(box.x, `label ${index} starts inside`).toBeGreaterThanOrEqual(contentBox.x - 1);
    expect(box.x + box.width, `label ${index} ends inside`).toBeLessThanOrEqual(
      contentBox.x + contentBox.width + 1,
    );
  }
}

test.describe("schedule timeline layout", () => {
  let scheduleId = "";

  // Seed once per worker: `fullyParallel` re-runs beforeAll per test in the same
  // process, where the module-level NS (and so every name) is unchanged.
  const seedOnce = seedOncePerWorker();
  test.beforeAll(async ({ request }) => {
    await seedOnce(async () => {
      const me = await orpc<{ id: string }>(request, "auth", "getCurrentUserProfile");
      const schedule = await orpc<{ id: string }>(request, "oncall", "createSchedule", {
        name: `Timeline layout ${NS}`,
        timeZone: "UTC",
        layers: [
          {
            name: "Daily",
            startDate: "2026-01-05",
            handoffTime: "09:00",
            rotationLength: 1,
            rotationUnit: "days",
            simultaneous: false,
            participants: [me.id],
            restrictions: [],
          },
        ],
      });
      scheduleId = schedule.id;
    });
  });

  for (const size of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "phone", width: 390, height: 844 },
  ]) {
    test(`day labels and blocks fit the timeline on ${size.name} (${size.width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(`/oncall/schedules/${scheduleId}`, { timeout: NAV });
      await assertHeaderInsideTimeline({ page });
      const blocks = page.getByTestId("schedule-timeline-content").first().getByRole("listitem");
      await expect.poll(() => blocks.count()).toBeGreaterThan(0);
      const block = blocks.first();
      const name = await block.getAttribute("aria-label");
      expect(name).toMatch(/, .+ to .+/);
      expect(await block.getAttribute("title")).toBe(name);
    });
  }
});
