import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Locator, Page } from "@playwright/test";

/**
 * The call flow editor, end to end, on the real app.
 *
 * Desktop: build a flow on the canvas - add a key question, connect key 1 to
 * acknowledge by tapping (select the output, then the node), key 2 to escalate
 * by DRAGGING the connection, "no answer" back to the question (a loop that the
 * question's retry limit ends), save, and find the flow again.
 *
 * Phone (375px): the same graph as an outline; change where an output goes with
 * its picker (no drag), edit a node in the bottom sheet, look at the read-only
 * overview, and save.
 *
 * Boot-once, data-isolated: flow names are namespaced.
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const NAV = 30_000;

/** Capture the viewport when SHOTS_DIR is set, with the editor scrolled to the top of the window. */
async function shot({
  page,
  name,
  scrollEditorToTop = true,
}: {
  page: Page;
  name: string;
  scrollEditorToTop?: boolean;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  if (scrollEditorToTop) {
    await page
      .getByTestId("flow-editor")
      .evaluate((element) => element.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** A wide window, so the inspector sits beside the canvas. */
const DESKTOP = { width: 1920, height: 1500 } as const;

/** Select a node by its header: the middle of a card is one of its output buttons. */
/** The title a card shows for each node id of the default call. */
const NODE_TITLES: Readonly<Record<string, string>> = {
  alert: "Ask for a key",
  ask: "Ask for a key",
  acknowledge: "Acknowledge",
  escalate: "Escalate",
  hangup: "Hang up",
  say: "Say",
};

async function selectNode({
  page,
  id,
}: {
  page: Page;
  id: string;
}): Promise<void> {
  await page
    .getByTestId(`flow-node-${id}`)
    .getByText(NODE_TITLES[id] ?? id, { exact: true })
    .first()
    .click();
}

async function centerOf({
  locator,
}: {
  locator: Locator;
}): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("builds a branching flow on the canvas: tap to connect, drag to connect, a limited loop, save", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/settings/voice/builder/new", {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "New call flow", level: 1 }),
  ).toBeVisible({ timeout: NAV });
  // On a common laptop width the "Add a step" buttons stay on one line (GH-83).
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(async () => {
    const tops = await page
      .getByRole("button", { name: /^Add step: / })
      .evaluateAll((buttons) =>
        buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
      );
    expect(tops.length).toBeGreaterThan(1);
    expect(new Set(tops).size).toBe(1);
  }).toPass({ timeout: NAV });
  await page.setViewportSize(DESKTOP);
  const name = `E2E branching flow ${NS}`;
  await page.locator("#vc-name").fill(name);

  // A new key question: it is selected, so its inspector is open.
  await page.getByRole("button", { name: "Add step: Ask for a key" }).click();
  await expect(page.getByTestId("flow-node-ask")).toBeVisible();
  await page
    .locator("#vc-ask-prompt")
    .fill(
      `E2E ${NS}: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, 2 to escalate.`,
    );
  await page.getByRole("button", { name: "Key 2", exact: true }).click();
  await expect(page.getByTestId("port-ask-2")).toBeVisible();
  await page.getByRole("button", { name: "Make this the first step" }).click();

  // Nothing leads to the old first step any more; the list says so. Delete it.
  const problems = page.getByRole("list", { name: "Problems in this flow" });
  await expect(problems.getByRole("alert").first()).toBeVisible();
  await selectNode({ page, id: "alert" });
  // Two key questions share a title, so each is named by what it says.
  await page
    .getByRole("button", { name: /^Delete Ask for a key "Checkstack alert/ })
    .click();
  await expect(page.getByTestId("flow-node-alert")).toHaveCount(0);
  // The default call's Hang up card was only reachable from the deleted node: delete it too.
  await selectNode({ page, id: "hangup" });
  await page.getByRole("button", { name: /^Delete Hang up/ }).click();
  await expect(page.getByTestId("flow-node-hangup")).toHaveCount(0);

  // Everything on screen before connecting: the canvas mid-window (the sticky save bar covers the bottom edge) and fitted.
  await page
    .getByTestId("flow-canvas")
    .evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await page.waitForTimeout(600);

  // Connect key 1 -> acknowledge by TAP: select the output, then "Connect here" on the target.
  await selectNode({ page, id: "ask" });
  await page.getByTestId("port-ask-1").click();
  await expect(page.getByTestId("port-ask-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByText(/Choose what happens after "Press 1" of Ask for a key/),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Connect here: go to Acknowledge next",
    })
    .click();
  await expect(page.getByTestId("port-ask-1")).toContainText("Acknowledge");

  // Connect key 2 -> escalate by DRAGGING from its handle to the node's input.
  const handle = page.locator(
    '.react-flow__handle[data-nodeid="ask"][data-handleid="2"]',
  );
  const target = page.locator(
    '.react-flow__handle[data-nodeid="escalate"].target',
  );
  const from = await centerOf({ locator: handle });
  const to = await centerOf({ locator: target });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("port-ask-2")).toContainText("Escalate");

  // "No answer" and "Other key" repeat the question: a loop the retry limit ends.
  await selectNode({ page, id: "ask" });
  for (const label of ["No answer", "Other key"]) {
    await page
      .getByRole("combobox", { name: `${label} of Ask for a key: what happens next` })
      .click();
    await page.getByRole("option", { name: "Repeat this step" }).click();
  }
  await expect(page.getByTestId("port-ask-no-answer")).toContainText("Repeats this step");
  await expect(page.getByLabel("Ask again at most")).toHaveValue("2");
  await expect(problems).toContainText("No problems found.");
  // Tidy up: the question first, its answers to the right.
  await page.getByRole("button", { name: "Tidy up" }).click();
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await page.waitForTimeout(600);
  await shot({ page, name: "flow-editor-desktop-branching" });

  await page.getByRole("button", { name: "Create call flow" }).click();
  // Back on the list of call flows, not on another section of the settings.
  await expect(page).toHaveURL(/\/settings\/voice\/flows$/, { timeout: NAV });
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible({
    timeout: NAV,
  });

  // The saved flow opens again with its graph: the question, both decisions, its connections.
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByTestId("flow-node-ask")).toBeVisible({ timeout: NAV });
  await expect(page.getByTestId("flow-node-acknowledge")).toBeVisible();
  await expect(page.getByTestId("flow-node-escalate")).toBeVisible();
  await expect(page.getByTestId("port-ask-1")).toContainText("Acknowledge");
  await expect(page.getByTestId("port-ask-2")).toContainText("Escalate");
  await expect(page.getByTestId("port-ask-no-answer")).toContainText("Repeats this step");
});

test("desktop: the inspector shows the node's settings, and a problem is pinned on the node and its output", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/settings/voice/builder/new", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByTestId("flow-canvas")).toBeVisible({ timeout: NAV });
  await expect(page.getByTestId("node-inspector")).toBeVisible();
  await page.getByRole("button", { name: "Tidy up" }).click();
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await shot({ page, name: "flow-editor-desktop-inspector" });

  // Take key 9 away from its destination: the output turns red and the summary says why.
  await page
    .getByRole("combobox", { name: "Press 9 of Ask for a key: what happens next" })
    .click();
  await page.getByRole("option", { name: "No next step" }).click();
  await expect(page.getByTestId("flow-node-issues-alert")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Problems in this flow" }),
  ).toContainText('"Press 9" of Ask for a key has no next step');
  await page
    .getByRole("list", { name: "Problems in this flow" })
    .getByRole("button", { name: /"Press 9" of Ask for a key has no next step/ })
    .click();
  await shot({ page, name: "flow-editor-desktop-validation" });
});

test("phone: an outline with a picker per output, a bottom sheet, an overview, and save", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/settings/voice/builder/new", {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "New call flow", level: 1 }),
  ).toBeVisible({ timeout: NAV });
  const name = `E2E phone flow ${NS}`;
  await page.locator("#vc-name").fill(name);

  // The outline: a card per node in flow order, no canvas, no drag.
  const outline = page.getByRole("list", { name: "Call flow outline" });
  await expect(outline).toBeVisible();
  await expect(page.getByTestId("flow-canvas")).toHaveCount(0);
  await expect(page.getByTestId("outline-node-alert")).toBeVisible();
  // A tall window (still 375px wide) so the whole outline is in the picture.
  await page.setViewportSize({ width: 375, height: 1500 });
  await shot({ page, name: "flow-editor-phone-outline" });
  await page.setViewportSize({ width: 375, height: 812 });

  // Send key 9 to "escalate" with its picker instead of repeating the question.
  await page
    .getByRole("combobox", { name: "Press 9 of Ask for a key: what happens next" })
    .click();
  await page.getByRole("option", { name: /^Escalate/ }).click();
  await expect(
    page.getByRole("combobox", { name: "Press 9 of Ask for a key: what happens next" }),
  ).toContainText("Escalate");

  // "New node..." from an output creates the node and connects it.
  await page
    .getByRole("combobox", { name: "No answer of Ask for a key: what happens next" })
    .click();
  await page.getByRole("option", { name: "New: Say" }).click();
  const sheet = page.getByTestId("node-sheet");
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Text").fill("Thanks, take care.");
  await page.waitForTimeout(700);
  await shot({
    page,
    name: "flow-editor-phone-sheet",
    scrollEditorToTop: false,
  });
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  // The default call's own Hang up card lost its only way in: delete it.
  await page
    .getByTestId("outline-node-hangup")
    .getByRole("button", { name: /Edit/ })
    .click();
  await sheet.getByRole("button", { name: "Delete Hang up" }).click();
  await expect(page.getByTestId("outline-node-hangup")).toHaveCount(0);
  // The new node is the last one in the flow: its own output must go somewhere.
  await expect(
    page.getByRole("list", { name: "Problems in this flow" }),
  ).toContainText('"Then" of Say has no next step');
  await page
    .getByRole("combobox", { name: "Then of Say: what happens next" })
    .click();
  await page.getByRole("option", { name: "Add a hang up step" }).click();
  // The new Hang up card opens in the sheet; close it to see the whole flow.
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("No problems found.")).toBeVisible();

  // The read-only overview of the whole flow.
  await page.getByRole("radio", { name: "Overview" }).click();
  await expect(page.getByTestId("flow-canvas")).toBeVisible();
  await expect(page.getByText(/Pinch to zoom/)).toBeVisible();
  await page.waitForTimeout(500);
  await shot({ page, name: "flow-editor-phone-overview" });
  await page.getByRole("radio", { name: "Outline" }).click();

  await page.getByRole("button", { name: "Create call flow" }).click();
  // Back on the list of call flows, not on another section of the settings.
  await expect(page).toHaveURL(/\/settings\/voice\/flows$/, { timeout: NAV });
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible({
    timeout: NAV,
  });
});
