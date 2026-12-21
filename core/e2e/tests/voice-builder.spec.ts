import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * The call builder (Settings > Organization > Voice calls) end to end:
 * create a flow from the default call and save it, and the validation errors
 * pinned on nodes and outputs (an output without a connection, a node with
 * nothing leading to it) that block Save.
 *
 * Boot-once, data-isolated: the flow name is namespaced and nothing asserts
 * on whole-list state.
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const FLOW_NAME = `E2E alert call ${NS}`;
const NAV = 30_000;

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (dir)
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

async function openNewFlow({ page }: { page: Page }): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/settings/voice/builder/new", {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "New call flow", level: 1 }),
  ).toBeVisible({ timeout: NAV });
  await expect(page.getByTestId("flow-canvas")).toBeVisible();
}

test("creates a call flow from the default call and lists it", async ({
  page,
}) => {
  await openNewFlow({ page });

  await page.locator("#vc-name").fill(FLOW_NAME);
  // The starting flow is the default call: a key question and two outcome cards (acknowledge, escalate).
  await expect(page.getByTestId("flow-node-alert")).toBeVisible();
  await expect(page.getByTestId("flow-node-acknowledge")).toBeVisible();
  await expect(page.getByTestId("flow-node-escalate")).toBeVisible();
  const prompt = page.locator("#vc-alert-prompt");
  await prompt.fill(
    `E2E ${NS}: {{problem.title}} on {{system.name}}. Press 1 to acknowledge.`,
  );
  await expect(page.getByText("No problems found.")).toBeVisible();

  await shot({ page, name: "voice-builder-new-flow" });
  await page.getByRole("button", { name: "Create call flow" }).click();

  await expect(page).toHaveURL(/\/settings\/voice$/, { timeout: NAV });
  // The flows are listed on the "Call flows" tab (Voice calls opens on Assistant).
  await page.getByRole("tab", { name: "Call flows" }).click();
  await expect(page.getByText(FLOW_NAME, { exact: true })).toBeVisible({
    timeout: NAV,
  });
  await shot({ page, name: "voice-settings-flow-list" });
});

test("deleting a node leaves its connections as problems on the outputs, not as dangling jumps", async ({
  page,
}) => {
  await openNewFlow({ page });

  await page
    .getByTestId("flow-node-escalate")
    .getByText("Escalate", { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Delete Escalate" }).click();
  await expect(page.getByTestId("flow-node-escalate")).toHaveCount(0);

  // Key 2 led there: it is now an unconnected output, pinned on its node, and listed.
  const problems = page.getByRole("list", { name: "Problems in this flow" });
  await expect(problems.getByRole("alert")).toContainText(
    '"Press 2" of "alert" is not connected',
  );
  await expect(page.getByTestId("flow-node-issues-alert")).toBeVisible();
});

test("shows the validation error for an unconnected output, pinned on the node, and does not save", async ({
  page,
}) => {
  await openNewFlow({ page });
  await page.locator("#vc-name").fill(`E2E broken output ${NS}`);

  // Disconnect key 9 in the inspector (the alert node is selected at the start).
  await page
    .getByRole("combobox", { name: "Press 9 of Ask for a key: where it goes" })
    .click();
  await page.getByRole("option", { name: "Not connected" }).click();

  const problems = page.getByRole("list", { name: "Problems in this flow" });
  await expect(problems.getByRole("alert")).toContainText(
    '"Press 9" of "alert" is not connected',
  );
  await expect(page.getByTestId("flow-node-issues-alert")).toBeVisible();
  await shot({ page, name: "voice-builder-validation-error" });

  // Saving is refused: the editor stays open and the problem is still listed.
  await page.getByRole("button", { name: "Create call flow" }).click();
  await expect(page).toHaveURL(/\/settings\/voice\/builder\/new$/);
  await expect(problems.getByRole("alert")).toContainText("is not connected");
});
