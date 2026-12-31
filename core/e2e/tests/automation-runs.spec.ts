import { test, expect, type Page } from "@checkstack/test-utils-frontend/playwright";
import { listOf } from "./support/lists";

/**
 * What a run says about itself: a run that went on after a failed step is never
 * shown as succeeded, and a system lists the runs an incident of it started.
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM = `Orders API-${NS}`;
const AUTOMATION = `Tidy up-${NS}`;

async function rpc<T>({
  page,
  plugin,
  proc,
  input,
}: {
  page: Page;
  plugin: string;
  proc: string;
  input: unknown;
}): Promise<T> {
  const res = await page.request.post(`/api/${plugin}/${proc}`, { data: { json: input } });
  const text = await res.text();
  expect(res.ok(), `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`).toBeTruthy();
  return (JSON.parse(text) as { json: T }).json;
}

let systemId = "";
let automationId = "";

test("a run with a failed step finishes with errors", async ({ page }) => {
  const system = await rpc<{ id: string }>({
    page,
    plugin: "catalog",
    proc: "createSystem",
    input: { name: SYSTEM },
  });
  systemId = system.id;
  const { application } = await rpc<{ application: { id: string } }>({
    page,
    plugin: "auth",
    proc: "createApplication",
    input: { name: `Runner-${NS}` },
  });
  // It only hears about an incident it may read, on a system it may read.
  const role = await rpc<{ id: string }>({
    page,
    plugin: "auth",
    proc: "createCustomRole",
    input: {
      name: `Runner-${NS}`,
      basePreset: "none",
      addedCapabilities: ["catalog.viewSystems", "incident.respond"],
      removedCapabilities: [],
    },
  });
  await rpc({
    page,
    plugin: "auth",
    proc: "updateApplication",
    input: { id: application.id, roles: [role.id] },
  });
  const automation = await rpc<{ id: string }>({
    page,
    plugin: "automation",
    proc: "createAutomation",
    input: {
      name: AUTOMATION,
      runAs: application.id,
      definition: {
        name: AUTOMATION,
        triggers: [
          {
            id: "opened",
            event: "incident.created",
            filter: `trigger.payload.systemIds[0] == "${systemId}"`,
          },
        ],
        conditions: [],
        actions: [
          {
            id: "resolve",
            action: "incident.resolve",
            // Resolving an incident that is gone fails.
            config: { incidentId: "gone" },
            continue_on_error: true,
          },
          { id: "say", action: "automation.log", config: { message: "Done", level: "info" } },
        ],
      },
    },
  });
  automationId = automation.id;
  await rpc({
    page,
    plugin: "incident",
    proc: "createIncident",
    input: { title: `Checkout is slow-${NS}`, severity: "minor", systemIds: [systemId] },
  });

  await expect
    .poll(
      async () => {
        const { items } = await rpc<{ items: Array<{ status: string; failedSteps: number }> }>({
          page,
          plugin: "automation",
          proc: "listRuns",
          input: { automationId },
        });
        return items.map((run) => [run.status, run.failedSteps]);
      },
      { timeout: 60_000 },
    )
    .toEqual([["success", 1]]);

  await page.goto(`/automations/${automationId}/runs`);
  const list = listOf(page);
  await expect(list.getByText("Finished with errors")).toBeVisible({ timeout: 20_000 });
  await expect(list.getByText("Succeeded")).toHaveCount(0);

  // A filter that matches nothing offers one way out, not two.
  await page.goto(`/automations/${automationId}/runs?status=cancelled`);
  await expect(page.getByRole("button", { name: /^Clear/ })).toHaveCount(1, { timeout: 20_000 });
});

test("the system lists the run its incident started", async ({ page }) => {
  await page.goto(`/systems/${systemId}/automations`);
  const tab = page.getByTestId("system-automations-tab");
  await expect(tab.getByText(AUTOMATION)).toBeVisible({ timeout: 20_000 });
  await expect(tab.getByText("Finished with errors").first()).toBeVisible();
});
