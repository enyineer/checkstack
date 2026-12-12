import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { pickResource } from "./support/pickers";

/**
 * Authenticated E2E for the markdown authoring surface: the Write/Preview
 * editor, its formatting toolbar, `#` cross-entity mentions, and the derived
 * "Referenced items" list.
 *
 * Boot-once variant: the DB is shared and non-empty, so every entity this file
 * creates is namespaced with a unique-per-run suffix (`NS`) and no test asserts
 * on global table state. Tests run serially because they form one chain: seed a
 * system -> seed a maintenance (the mention TARGET) -> create an incident ->
 * author an update that mentions the maintenance.
 *
 * Selectors come from the real component source (`MarkdownEditor`,
 * `ReferencedItems`, `IncidentUpdateForm`, `MaintenanceEditor`, `SystemEditor`)
 * - the editor's tablist is labelled "Editor mode", its toolbar buttons carry
 * aria-labels, and the mention popover is a listbox labelled "Mention
 * suggestions".
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Markdown E2E System-${NS}`;
const MAINTENANCE_TITLE = `Database upgrade-${NS}`;
const INCIDENT_TITLE = `Checkout degraded-${NS}`;

/**
 * Search terms that identify THIS run's records and nothing else.
 *
 * The e2e database is shared by every spec running in parallel, so a
 * human-readable substring like "Database" matches a dozen other runs' records.
 * The picker offers at most five results per record type (`limitPerType` in
 * `searchMentions`), so with enough parallel runs this spec's own record is
 * pushed clean off the list and the picker looks broken when it is not. These
 * carry the namespaced suffix, which is unique per run, and stay whitespace-free
 * because a mention query may not contain whitespace.
 */
const MAINTENANCE_QUERY = `upgrade-${NS}`;
const INCIDENT_QUERY = `degraded-${NS}`;

const NAV = 30_000;

/**
 * The seeded system's id, captured from the catalog browse link.
 *
 * The incident list renders titles as plain text, not links - the only UI path
 * into an incident's detail page is its SYSTEM's incident history, which is
 * keyed by system id. Same approach `maintenance.spec.ts` uses.
 */
let systemId = "";

test.describe("markdown editor", () => {
  test("seeds a system for the incident and maintenance to target", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: NAV });

    // The page header's "Add system" is the one create entry point.
    await page.getByRole("link", { name: "Add system", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Add system" }),
    ).toBeVisible();
    await dialog.getByLabel("Name").fill(SYSTEM_NAME);
    await dialog.getByRole("button", { name: "Add system" }).click();
    await expect(dialog).toBeHidden({ timeout: NAV });

    // Resolve the system's id from the browse view.
    await page.goto("/systems", { waitUntil: "commit" });
    // The Systems landing is a flat table (worst status first); wait for
    // its rows instead of expanding group sections.
    await expect(
      page.getByRole("main").getByTestId("systems-table-row").first(),
    ).toBeVisible({ timeout: NAV });

    const systemLink = page
      .getByRole("main")
      .getByRole("link")
      .filter({ hasText: SYSTEM_NAME });
    await expect(systemLink.first()).toBeVisible({ timeout: NAV });
    const href = await systemLink.first().getAttribute("href");
    systemId = href?.split("/").pop() ?? "";
    expect(systemId).not.toBe("");
  });

  test("the description field offers a Preview tab that renders markdown", async ({
    page,
  }) => {
    await page.goto("/maintenance", { timeout: NAV });

    await page.getByRole("button", { name: "Schedule maintenance" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Schedule maintenance" }),
    ).toBeVisible({ timeout: NAV });

    await dialog.getByLabel("Title").fill(MAINTENANCE_TITLE);
    // A maintenance requires a system, same as an incident.
    await pickResource({
      page,
      scope: dialog,
      label: "Affected systems",
      name: SYSTEM_NAME,
    });

    // The description is a MarkdownEditor: a Write/Preview tablist plus a
    // toolbar, in place of the plain textarea it replaced.
    const editorTabs = dialog.getByRole("tablist", { name: "Editor mode" });
    await expect(editorTabs).toBeVisible();

    await dialog.getByLabel("Description").fill("Upgrading **Postgres** to 17.");

    // Preview renders through the SAME MarkdownBlock the saved content uses, so
    // the emphasis must actually render rather than showing the raw asterisks.
    const previewTab = editorTabs.getByRole("tab", { name: "preview" });
    await expect(async () => {
      await previewTab.click();
      // SHORT: inside a `toPass` loop, so it must fail fast enough to retry.
      await expect(previewTab).toHaveAttribute("aria-selected", "true", {
        timeout: 5000,
      });
    }).toPass({ timeout: NAV });
    const preview = dialog.getByRole("tabpanel");
    await expect(preview.getByText("Postgres", { exact: true })).toBeVisible();
    await expect(preview).not.toContainText("**Postgres**");

    // Back to Write and finish creating - this maintenance is the mention
    // TARGET for the later tests.
    await editorTabs.getByRole("tab", { name: "write" }).click();
    await expect(dialog.getByLabel("Description")).toBeVisible();


    await dialog
      .getByRole("button", { name: "Schedule maintenance", exact: true })
      .click();
    await expect(dialog).toBeHidden({ timeout: NAV });
  });

  test("an empty editor says there is nothing to preview", async ({ page }) => {
    await page.goto("/incidents", { timeout: NAV });
    await page
      .getByRole("button", { name: "Report incident", exact: true })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible({ timeout: NAV });

    // Retry the switch: clicking a tab while the dialog is still running its
    // open animation can land before the handler is live, so a single click is
    // flaky here (it passed one run and failed the next). Retrying proves the
    // behaviour without pinning the test to animation timing.
    const previewTab = dialog
      .getByRole("tablist", { name: "Editor mode" })
      .getByRole("tab", { name: "preview" });
    await expect(async () => {
      await previewTab.click();
      // SHORT: inside a `toPass` loop, so it must fail fast enough to retry.
      await expect(previewTab).toHaveAttribute("aria-selected", "true", {
        timeout: 5000,
      });
    }).toPass({ timeout: NAV });

    await expect(dialog.getByText("Nothing to preview.")).toBeVisible();

    await dialog.getByRole("button", { name: "Cancel" }).click();
    const discard = page.getByRole("dialog", { name: "Discard changes?" });
    if (await discard.isVisible().catch(() => false)) {
      await discard.getByRole("button", { name: "Discard" }).click();
    }
    await expect(
      page.getByRole("dialog", { name: "Report incident" }),
    ).toBeHidden();
  });

  test("the DESCRIPTION field offers mentions too, not just update messages", async ({
    page,
  }) => {
    // REGRESSION GUARD. Mentions were wired into the update-message editor
    // only, so an incident's or maintenance's DESCRIPTION - the same
    // `MarkdownEditor`, on the create AND edit dialogs - silently swallowed
    // `#`: no picker, and the text stayed a literal `#Foo`.
    //
    // The asymmetry was invisible from either side. The renderer had always
    // handled it (the description is one of the documents fed to
    // `useMentionResolution`), so a reference WOULD have resolved on the detail
    // page - there was simply no way to author one.
    await page.goto("/incidents", { timeout: NAV });
    await page
      .getByRole("button", { name: "Report incident", exact: true })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible({ timeout: NAV });

    const description = dialog.getByLabel("Description");
    await description.fill("Follow-up to ");
    await description.press("#");
    // Human-paced: the trigger state is synced from key events, so
    // machine-speed input can leave it behind and insert over a stale range.
    await description.pressSequentially(MAINTENANCE_QUERY, { delay: 25 });

    // The picker is a portal, so it is NOT inside the dialog's subtree in the
    // accessibility tree sense - query it from the page, not from `dialog`.
    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });
    await suggestions
      .getByRole("option", { name: new RegExp(escapeRegex(MAINTENANCE_TITLE)) })
      .click();

    // Stored as the same context-free reference an update message produces.
    await expect(description).toHaveValue(
      new RegExp(
        String.raw`Follow-up to \[` +
          escapeRegex(MAINTENANCE_TITLE) +
          String.raw`\]\(checkstack:maintenance/[\w-]+\) $`,
      ),
    );

    // Leave the DB as we found it - this spec's chain creates its incident in
    // the next test, and a stray extra one would confuse its row lookup.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    const discard = page.getByRole("dialog", { name: "Discard changes?" });
    if (await discard.isVisible().catch(() => false)) {
      await discard.getByRole("button", { name: "Discard" }).click();
    }
    await expect(
      page.getByRole("dialog", { name: "Report incident" }),
    ).toBeHidden();
  });

  test("creates an incident to author updates against", async ({ page }) => {
    await page.goto("/incidents", { timeout: NAV });
    await page
      .getByRole("button", { name: "Report incident", exact: true })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible({ timeout: NAV });

    await dialog.getByLabel("Title").fill(INCIDENT_TITLE);
    // Search the affected-systems picker for the seeded system.
    await pickResource({
      page,
      scope: dialog,
      label: "Affected systems",
      name: SYSTEM_NAME,
    });
    await dialog.getByRole("button", { name: "Report incident", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: NAV });

    await expect(page.getByText(INCIDENT_TITLE).first()).toBeVisible({
      timeout: NAV,
    });
  });

  test("the toolbar wraps a selection in bold", async ({ page }) => {
    await openIncidentDetail(page);

    const message = await openUpdateForm(page);
    await message.fill("emphasise me");
    // Select everything, then apply Bold - the transform wraps the SELECTION,
    // it does not append a placeholder.
    await message.press("ControlOrMeta+a");
    await page.getByRole("button", { name: "Bold", exact: true }).click();

    await expect(message).toHaveValue("**emphasise me**");
  });

  test("typing # offers mentions and inserts one as a markdown link", async ({
    page,
  }) => {
    await openIncidentDetail(page);

    const message = await openUpdateForm(page);
    await message.fill("Caused by ");
    // The picker triggers on a `#` that starts a word.
    await message.press("#");
    await message.pressSequentially(MAINTENANCE_QUERY);

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });
    await expect(
      suggestions.getByRole("option", { name: new RegExp(MAINTENANCE_TITLE) }),
    ).toBeVisible();

    await suggestions
      .getByRole("option", { name: new RegExp(MAINTENANCE_TITLE) })
      .click();

    // A mention is stored as an ordinary markdown link whose href names WHAT it
    // points at, never a URL - so it can resolve differently per context.
    await expect(message).toHaveValue(
      new RegExp(
        String.raw`Caused by \[` +
          escapeRegex(MAINTENANCE_TITLE) +
          String.raw`\]\(checkstack:maintenance/[\w-]+\) $`,
      ),
    );
  });

  test("the mention picker is not clipped by the editor, and does not cover it", async ({
    page,
  }) => {
    // REGRESSION GUARD. The picker used to be a `position: absolute` list
    // anchored to the bottom of the write pane, which put it INSIDE the
    // editor's `overflow-hidden` shell (that shell exists to keep the
    // textarea's corners rounded). Two consequences, both reported:
    //
    //   1. A picker taller than the field was CLIPPED - the top rows were
    //      painted away and the list was unreadable.
    //   2. It was drawn straight over the text being typed.
    //
    // Neither is catchable by `toBeVisible()`, which the other mention tests
    // already assert: Playwright's visibility check is a non-empty bounding
    // box, and an ancestor's `overflow: hidden` clips PAINTING without changing
    // the element's layout box. So a fully clipped list still reports visible,
    // with a plausible size, at a plausible position. That is exactly how this
    // shipped. The assertions below are on containment and geometry instead.
    await openIncidentDetail(page);

    const message = await openUpdateForm(page);
    await message.fill("Caused by ");
    await message.press("#");

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });

    // (1) Walk up from the textarea to its nearest CLIPPING ancestor and prove
    // the picker escaped it. This is the defect itself, stated directly.
    const escapedTheClipper = await page.evaluate(
      ([field, list]) => {
        let node = (field as Element).parentElement;
        while (node) {
          const style = globalThis.getComputedStyle(node);
          if (style.overflowX !== "visible" || style.overflowY !== "visible") {
            return !node.contains(list as Element);
          }
          node = node.parentElement;
        }
        // No clipping ancestor at all - nothing could have clipped it.
        return true;
      },
      [
        await message.elementHandle(),
        await suggestions.elementHandle(),
      ] as const,
    );
    expect(escapedTheClipper).toBe(true);

    // (2) It must sit clear of the field rather than on top of it - entirely
    // above or entirely below, never overlapping the text being written.
    const field = await message.boundingBox();
    const list = await suggestions.boundingBox();
    expect(field).not.toBeNull();
    expect(list).not.toBeNull();
    if (!field || !list) return;

    const below = list.y >= field.y + field.height - 1;
    const above = list.y + list.height <= field.y + 1;
    expect(below || above).toBe(true);

    // (3) And it must be fully on screen. Radix's collision handling flips the
    // list above the field when there is no room below; the old absolute box
    // had no such notion and simply ran off the edge.
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    if (!viewport) return;
    expect(list.y).toBeGreaterThanOrEqual(-1);
    expect(list.y + list.height).toBeLessThanOrEqual(viewport.height + 1);
  });

  test("the mention picker can be navigated and chosen with the KEYBOARD", async ({
    page,
  }) => {
    // REGRESSION GUARD. Trigger detection re-runs on every keyup, including the
    // arrow keys the open picker already consumed on keydown. It used to reset
    // the highlighted option each time, so arrow keys did nothing and Enter
    // always inserted the FIRST suggestion. Clicking an option with the mouse
    // (as the other tests do) never exercises that path.
    await openIncidentDetail(page);

    const message = await openUpdateForm(page);
    await message.fill("See ");
    await message.press("#");

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });

    const options = suggestions.getByRole("option");
    const optionCount = await options.count();
    // Only meaningful with something to move to.
    test.skip(optionCount < 2, "needs at least two mentionable records");

    // The picker must START on the first suggestion. The popover can open UNDER
    // a cursor the author has not moved (they left it on the button that opened
    // the form), and the browser fires `mouseenter` on the option that lands
    // under it. Honouring that `mouseenter` moved the highlight onto a record
    // nobody pointed at, so ArrowDown then stepped from there and Enter inserted
    // the wrong record - which is exactly how this test failed about one run in
    // three under load. The stationary-pointer case itself is pinned
    // deterministically in `MarkdownEditor.mentionPicker.test.tsx`, because
    // Playwright cannot deliver a `mouseenter` without moving the mouse.
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");

    // Read the option TITLES from their label span. `textContent()` on the
    // option would concatenate the title and the description with no separator,
    // and only the title is inserted into the document.
    const titleOf = async (index: number) =>
      (
        (await options.nth(index).locator("span").first().textContent()) ?? ""
      ).trim();
    const firstTitle = await titleOf(0);
    const secondTitle = await titleOf(1);
    expect(secondTitle).not.toBe(firstTitle);

    await message.press("ArrowDown");
    // The highlight must MOVE and stay moved after the KEYUP - the keyup is
    // where the regression lived.
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "false");

    await message.press("Enter");
    // Enter inserts the option the user actually navigated to, not the first.
    await expect(message).toHaveValue(new RegExp(escapeRegex(secondTitle)));
    await expect(message).not.toHaveValue(new RegExp(escapeRegex(firstTitle)));
  });

  /**
   * The change capture for the mention picker, kept apart from the keyboard test
   * above on purpose: that one runs at the DEFAULT viewport, where the popover
   * can open under the cursor the form left behind (the geometry that produced
   * the flake). Resizing it would move the popover and quietly defuse the guard.
   *
   * Nothing here mutates data, so it sits anywhere in the chain after the
   * incident exists.
   */
  test("captures the mention picker with the first option highlighted", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openIncidentDetail(page);

    const message = await openUpdateForm(page);
    // Capture the SETTLED state. The popover fades in over 150ms and the option
    // rows transition their colour, so a screenshot taken mid-flight shows the
    // page bleeding through the list with the highlight still in transit (and
    // Playwright's screenshot does not fast-forward either). This is a capture
    // concern only - the assertions below run against the real component.
    await page.addStyleTag({
      content:
        "* { transition: none !important; animation: none !important; }",
    });
    await message.fill("See ");
    await message.press("#");

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });

    const options = suggestions.getByRole("option");
    test.skip(
      (await options.count()) < 2,
      "needs at least two mentionable records",
    );

    // Park the pointer off the list. At this viewport the popover opens above
    // the field, under the cursor the form left behind, and its hover tint would
    // otherwise read as the highlight in the capture.
    await page.mouse.move(0, 0);

    // The picker opens on the first suggestion.
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/mention-picker-first-option-highlighted.png`
        : undefined,
    });

    // And ArrowDown moves it to the next one.
    await message.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "false");
    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/mention-picker-second-option-highlighted.png`
        : undefined,
    });
  });

  test("a posted mention renders as a link and appears in Referenced items", async ({
    page,
  }) => {
    await openIncidentDetail(page);

    const message = await openUpdateForm(page);
    await message.fill("Related to ");
    await message.press("#");
    await message.pressSequentially(MAINTENANCE_QUERY);

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });
    await suggestions
      .getByRole("option", { name: new RegExp(MAINTENANCE_TITLE) })
      .click();

    await page.getByRole("button", { name: "Post update" }).click();
    // The form closes only in the mutation's onSuccess. Asserted on the message
    // FIELD, never the submit button, which relabels to "Posting..." the moment
    // submit starts and would make this pass before the post landed.
    await expect(page.getByLabel("Update message")).toBeHidden({
      timeout: NAV,
    });

    // TWO links now carry the maintenance title: the INLINE mention inside the
    // update, and the "Referenced items" chip below it.
    //
    // The count is the point. This used to assert
    // `getByRole("link", { name: MAINTENANCE_TITLE }).first()`, which matched
    // the CHIP - a plain router Link that renders whether or not the inline
    // mention works. So the test passed while every inline mention rendered as
    // dead text (react-markdown blanks any href outside its safe-protocol list
    // before the renderer sees it). Asserting the count is what distinguishes
    // "the mention resolved" from "the chip exists".
    const mentionLinks = page
      .getByRole("main")
      .getByRole("link", { name: MAINTENANCE_TITLE });
    await expect(mentionLinks).toHaveCount(2, { timeout: NAV });
    for (const link of await mentionLinks.all()) {
      await expect(link).toHaveAttribute("href", /\/maintenance\/[\w-]+/);
    }

    // "Referenced items" is DERIVED from the authored text on render - nothing
    // is stored twice - so the freshly posted update populates it immediately.
    await expect(page.getByText("Referenced items")).toBeVisible({
      timeout: NAV,
    });
  });

  /**
   * The MAINTENANCE detail page is the third authoring surface (admin incident
   * detail, admin maintenance detail, public status page) and had no mention
   * coverage at all. It renders through the same `StatusUpdateTimeline` +
   * `Markdown` path, but nothing proved that - and the react-markdown
   * `urlTransform` defect broke every one of them identically while the
   * incident test still passed on the "Referenced items" chip.
   */
  test("a mention posted on the MAINTENANCE detail page also resolves", async ({
    page,
  }) => {
    await openMaintenanceDetail(page);

    const message = await openUpdateForm(page);
    await message.fill("Caused by ");
    await message.press("#");
    // Human-paced: the picker's trigger state is synced from key events, so
    // machine-speed input can leave it behind and insert over a stale range.
    await message.pressSequentially(INCIDENT_QUERY, { delay: 25 });

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });
    await suggestions
      .getByRole("option", { name: new RegExp(escapeRegex(INCIDENT_TITLE)) })
      .click();
    await expect(message).toHaveValue(/\(checkstack:incident\/[\w-]+\)/);

    await page.getByRole("button", { name: "Post update" }).click();
    await expect(page.getByLabel("Update message")).toBeHidden({
      timeout: NAV,
    });

    // Inline mention + "Referenced items" chip, both pointing at the incident.
    const mentionLinks = page
      .getByRole("main")
      .getByRole("link", { name: INCIDENT_TITLE });
    await expect(mentionLinks).toHaveCount(2, { timeout: NAV });
    for (const link of await mentionLinks.all()) {
      await expect(link).toHaveAttribute("href", /\/incidents\/[\w-]+/);
    }
  });

  /**
   * LAST in the chain: it RESOLVES the incident, so anything after it would see
   * a closed record where the earlier tests expect an open one.
   */
  test("a RESOLVED incident is still mentionable", async ({ page }) => {
    // The picker asked for open records only, so the moment an incident was
    // resolved every reference to it became unauthorable - exactly when you
    // most want one ("recurrence of #Checkout degraded" in the follow-up).
    // Closed records are now offered, ranked behind everything still live
    // (ordering is pinned in `mention-search.logic.test.ts`).
    await openIncidentDetail(page);

    const resolve = page.getByRole("button", { name: "Resolve", exact: true });
    await expect(resolve).toBeVisible({ timeout: NAV });
    await resolve.click();
    // The control is gated on `status !== "resolved"`, so it disappearing IS
    // the confirmation that the mutation landed - no toast to race.
    await expect(resolve).toBeHidden({ timeout: NAV });

    await openMaintenanceDetail(page);
    const message = await openUpdateForm(page);
    await message.fill("Recurrence of ");
    await message.press("#");
    await message.pressSequentially(INCIDENT_QUERY, { delay: 25 });

    const suggestions = page.getByRole("listbox", {
      name: "Mention suggestions",
    });
    await expect(suggestions).toBeVisible({ timeout: NAV });

    const option = suggestions.getByRole("option", {
      name: new RegExp(escapeRegex(INCIDENT_TITLE)),
    });
    await expect(option).toBeVisible({ timeout: NAV });
    // The description carries the lifecycle, so the author can tell at a glance
    // that they are about to reference something already closed.
    await expect(option).toContainText("resolved");

    await option.click();
    await expect(message).toHaveValue(/\(checkstack:incident\/[\w-]+\)/);
  });
});

/** Escapes a string for safe embedding in a RegExp. */
function escapeRegex(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Opens the namespaced incident's detail page via its system's Incidents tab
 * - the only UI path in (the incident list renders titles as text).
 */
async function openIncidentDetail(page: Page): Promise<void> {
  expect(systemId).not.toBe("");
  await page.goto(`/systems/${systemId}/incidents`, {
    waitUntil: "commit",
  });
  await expect(
    page.getByTestId("system-incidents-tab"),
  ).toBeVisible({ timeout: NAV });

  const row = page.getByRole("row", { name: new RegExp(INCIDENT_TITLE) });
  await expect(row).toBeVisible({ timeout: NAV });
  await row.click();

  await expect(page).toHaveURL(/\/incidents\/(?!config)[^/]+(\?|$)/, { timeout: NAV });
  await expect(
    page.getByRole("heading", { name: INCIDENT_TITLE }),
  ).toBeVisible({ timeout: NAV });
}

/**
 * Opens the namespaced maintenance's detail page via its system's history -
 * the same indirection the incident detail page needs.
 */
async function openMaintenanceDetail(page: Page): Promise<void> {
  expect(systemId).not.toBe("");
  await page.goto(`/systems/${systemId}/incidents?kind=maintenance`, {
    waitUntil: "commit",
  });
  await page
    .getByRole("row", { name: new RegExp(escapeRegex(MAINTENANCE_TITLE)) })
    .click();
  await expect(
    page.getByRole("heading", { name: MAINTENANCE_TITLE }),
  ).toBeVisible({ timeout: NAV });
}

/** Opens the "add update" form and returns its message textarea. */
async function openUpdateForm(page: Page) {
  const addUpdate = page.getByRole("button", { name: /Add update/i }).first();
  if (await addUpdate.isVisible().catch(() => false)) {
    await addUpdate.click();
  }
  const message = page.getByLabel("Update message");
  await expect(message).toBeVisible({ timeout: NAV });
  return message;
}
