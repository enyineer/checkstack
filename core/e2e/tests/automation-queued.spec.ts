import { test, expect, type Locator, type Page } from "@checkstack/test-utils-frontend/playwright";
import { listOf } from "./support/lists";
import { setDarkAndSettle, setLight } from "./support/theme";

/**
 * What a person sees of an automation that is busy: a run that waits its turn
 * (`queued`), canceling it, and the count of events a `single` automation
 * turned away. Pictures go to SHOTS_DIR when it is set (CI leaves it unset).
 */

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const WAITING = "Waiting for the run before it";
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone-360", width: 360, height: 780 },
] as const;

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

async function shoot({ page, name }: { page: Page; name: string }) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await setLight(page);
  await page.screenshot({ path: `${dir}/${name}-light.png` });
  await setDarkAndSettle(page);
  await page.screenshot({ path: `${dir}/${name}-dark.png` });
  await setLight(page);
}

/** Nothing clips the text, and nothing makes the page scroll sideways. */
async function expectWhole({ page, text }: { page: Page; text: Locator }) {
  await expect(text).toBeVisible();
  const cut = await text.evaluate((element) => {
    for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      const clips = style.overflowX === "hidden" || style.textOverflow === "ellipsis";
      if (clips && node.scrollWidth > node.clientWidth + 1) return true;
    }
    return element.getBoundingClientRect().right > window.innerWidth + 1;
  });
  expect(cut, "the text is cut").toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test("a busy automation shows what waits and what it skipped", async ({ page }) => {
  const system = await rpc<{ id: string }>({
    page,
    plugin: "catalog",
    proc: "createSystem",
    input: { name: `Queue API-${NS}` },
  });
  const { application } = await rpc<{ application: { id: string } }>({
    page,
    plugin: "auth",
    proc: "createApplication",
    input: { name: `Queue runner-${NS}` },
  });
  const role = await rpc<{ id: string }>({
    page,
    plugin: "auth",
    proc: "createCustomRole",
    input: {
      name: `Queue runner-${NS}`,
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

  const create = async ({ mode }: { mode: "queued" | "single" }) => {
    const name = `Page on call (${mode})-${NS}`;
    const { id } = await rpc<{ id: string }>({
      page,
      plugin: "automation",
      proc: "createAutomation",
      input: {
        name,
        runAs: application.id,
        definition: {
          name,
          triggers: [
            {
              id: "opened",
              event: "incident.created",
              filter: `trigger.payload.systemIds[0] == "${system.id}"`,
            },
          ],
          conditions: [],
          actions: [{ id: "wait", delay: { seconds: 3600 } }],
          mode,
          max_runs: 7,
        },
      },
    });
    return id;
  };
  const queued = await create({ mode: "queued" });
  const single = await create({ mode: "single" });

  const openIncident = (title: string) =>
    rpc({
      page,
      plugin: "incident",
      proc: "createIncident",
      input: { title: `${title}-${NS}`, severity: "minor", systemIds: [system.id] },
    });
  const runsOf = async (automationId: string) => {
    const { items } = await rpc<{ items: Array<{ id: string; status: string }> }>({
      page,
      plugin: "automation",
      proc: "listRuns",
      input: { automationId },
    });
    return items;
  };
  const statusesOf = async (automationId: string) => {
    const runs = await runsOf(automationId);
    return runs.map((run) => run.status).toSorted();
  };

  await openIncident("Checkout is slow");
  await expect.poll(() => statusesOf(queued), { timeout: 60_000 }).toEqual(["waiting"]);
  await expect.poll(() => statusesOf(single), { timeout: 60_000 }).toEqual(["waiting"]);
  await openIncident("Checkout is down");
  await expect.poll(() => statusesOf(queued), { timeout: 60_000 }).toEqual(["pending", "waiting"]);
  await expect
    .poll(
      async () => {
        const automation = await rpc<{ skippedEvents?: { count: number } }>({
          page,
          plugin: "automation",
          proc: "getAutomation",
          input: { id: single },
        });
        return automation.skippedEvents?.count;
      },
      { timeout: 60_000 },
    )
    .toBe(1);
  const queuedRuns = await runsOf(queued);
  const pendingRun = queuedRuns.find((run) => run.status === "pending");
  if (!pendingRun) throw new Error("one run waits");

  for (const size of SIZES) {
    await page.setViewportSize(size);

    await page.goto(`/automations/${queued}/runs`);
    const label = listOf(page).getByText(WAITING, { exact: true }).filter({ visible: true });
    await expectWhole({ page, text: label });
    await expect(listOf(page).getByText("Not started").filter({ visible: true })).toBeVisible();
    await shoot({ page, name: `run-list-${size.name}` });

    await page.goto(`/automations/${queued}/runs/${pendingRun.id}`);
    await expectWhole({
      page,
      text: page.getByText(WAITING, { exact: true }).filter({ visible: true }).first(),
    });
    await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();
    await expect(page.getByText("This run has not started yet.")).toBeVisible();
    await shoot({ page, name: `run-page-${size.name}` });

    await page.goto(`/automations/${single}`);
    const skipped = page.getByText(/while a run was active, last at/);
    await expectWhole({ page, text: skipped });
    await skipped.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expect(skipped).toBeInViewport();
    await shoot({ page, name: `skipped-line-${size.name}` });
    await page.getByRole("button", { name: "If it is already running" }).click();
    await expect(page.getByRole("combobox", { name: "If it is already running" })).toBeFocused();
    await shoot({ page, name: `advanced-single-${size.name}` });
    const group = page.getByLabel("Group", { exact: false }).first();
    await group.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await shoot({ page, name: `general-card-${size.name}` });
  }

  await page.setViewportSize(SIZES[0]);
  await page.goto(`/automations/${queued}/runs/${pendingRun.id}`);
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect.poll(() => statusesOf(queued), { timeout: 30_000 }).toEqual(["cancelled", "waiting"]);
  await expect(page.getByText("Canceled", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("This run never started.")).toBeVisible();
  await shoot({ page, name: "run-page-canceled-desktop" });

  // The editor: no limit for `queued`, and switching modes keeps the number.
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto(`/automations/${queued}`);
    await page.getByRole("button", { name: /^Advanced/ }).click();
    const mode = page.getByRole("combobox", { name: "If it is already running" });
    const limit = page.getByLabel("Most runs at the same time");
    await expect(mode).toContainText("Wait, then run");
    await expect(limit).toHaveCount(0);
    await mode.scrollIntoViewIfNeeded();
    await shoot({ page, name: `advanced-queued-${size.name}` });
  }
  const mode = page.getByRole("combobox", { name: "If it is already running" });
  const choose = async (option: string) => {
    await mode.click();
    await page.getByRole("option", { name: option }).click();
  };
  await choose("Run both");
  await expect(page.getByLabel("Most runs at the same time")).toHaveValue("7");
  await choose("Wait, then run");
  await expect(page.getByLabel("Most runs at the same time")).toHaveCount(0);
  await choose("Stop the old run");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect
    .poll(async () => {
      const stored = await rpc<{ definition: { mode: string; max_runs: number } }>({
        page,
        plugin: "automation",
        proc: "getAutomation",
        input: { id: queued },
      });
      return [stored.definition.mode, stored.definition.max_runs];
    })
    .toEqual(["restart", 7]);

  for (const id of [queued, single]) {
    await rpc({ page, plugin: "automation", proc: "deleteAutomation", input: { id } });
  }
});
