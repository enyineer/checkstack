import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext } from "@playwright/test";

/**
 * Push check, end to end: a push check is assigned to a system, its ping URL is
 * created in the editor (shown once), a job calls it with `fetch`, and the run
 * appears in the check's history, labelled "Push". Data is namespaced per run so
 * parallel specs sharing the DB never collide.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Push system ${NS}`;
const CHECK_NAME = `Nightly backup ${NS}`;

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

test.describe("push check", () => {
  let configId = "";
  let pingUrl = "";

  test.beforeAll(async ({ request }) => {
    const system = await orpc<{ id: string }>(request, "catalog", "createSystem", {
      name: SYSTEM_NAME,
    });
    const created = await orpc<{ id: string }>(request, "healthcheck", "createAndAssign", {
      configuration: {
        name: CHECK_NAME,
        strategyId: "healthcheck-push.push",
        config: { schedule: "interval", everyMinutes: 60, graceSeconds: 300 },
        intervalSeconds: 60,
        collectors: [
          { id: crypto.randomUUID(), collectorId: "healthcheck-push.ping", config: {} },
        ],
      },
      systemId: system.id,
    });
    configId = created.id;
  });

  test("creates the ping URL in the editor and shows it once", async ({ page }) => {
    await page.goto(`/health-checks/${configId}`, { timeout: NAV_TIMEOUT });
    await expect(page.getByRole("heading", { name: CHECK_NAME, level: 1 })).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    // Open the system's settings sheet; the push check shows no location picker.
    await page.getByRole("row", { name: new RegExp(SYSTEM_NAME) }).click();
    await expect(page.getByRole("region", { name: "Ping URL" })).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await expect(page.getByText("No URL yet")).toBeVisible();
    await expect(page.getByRole("dialog").getByText("Locations")).toBeHidden();

    await page.getByRole("button", { name: "Create URL" }).click();
    const url = page.locator("code", { hasText: "/api/push/" }).first();
    await expect(url).toBeVisible({ timeout: NAV_TIMEOUT });
    pingUrl = ((await url.textContent()) ?? "").trim();
    expect(pingUrl).toMatch(/\/api\/push\/[\w-]{22}$/);

    // Once dismissed the token is gone for good.
    await page.getByRole("button", { name: "I have copied it" }).click();
    await expect(page.locator("body")).not.toContainText(pingUrl.split("/").pop()!);
    // A new URL waits for its first call instead of reporting a miss.
    await expect(page.getByText("Waiting for the first ping")).toBeVisible();
  });

  test("a ping sent with fetch shows up as a run labelled Push", async ({ page }) => {
    const path = new URL(pingUrl).pathname;
    await page.goto("/health-checks", { timeout: NAV_TIMEOUT });
    const status = await page.evaluate(async (target) => {
      const response = await fetch(target, { method: "POST" });
      return response.status;
    }, path);
    expect(status).toBe(200);

    await page.goto(`/health-checks/${configId}/runs`, { timeout: NAV_TIMEOUT });
    await expect(page.getByText("Push", { exact: true }).first()).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    // A wrong token is indistinguishable from any other unknown URL.
    const unknown = await page.evaluate(async () => {
      const response = await fetch("/api/push/AAAAAAAAAAAAAAAAAAAAAA");
      return response.status;
    });
    expect(unknown).toBe(404);
  });
});
