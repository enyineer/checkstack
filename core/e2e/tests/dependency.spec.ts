import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { pickResource } from "./support/pickers";
import { createSystemViaEditor } from "./support/catalog";

/**
 * Dependencies & map area.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * boot-once specs run in PARALLEL against that single shared DB. The DB is
 * therefore non-empty and shared, so this file is fully data-isolated: every
 * system it creates (and the dependency between them) is namespaced with a
 * unique-per-run suffix (`NS`) so parallel specs never collide, and no test
 * asserts on global table state (no empty graph, no "no systems", no global
 * counts). Tests within this file still run serially (the create -> wire ->
 * verify chain).
 *
 * Routes under test:
 *   - /systems/map            (interactive topology graph)
 *   - /systems?configure=1            (system creation)
 *   - /systems/:systemId  (the "Manage dependencies" dialog hosting the
 *                                 dependency editor slot)
 *
 * Source of selectors:
 *   - DependencyMapPage.tsx  → heading "Dependency map", graph toolbar buttons
 *   - SystemsPage.tsx / SystemCreatePage.tsx → "New system" (support/catalog.ts)
 *   - SystemDetailPage.tsx   → the "Manage dependencies" pencil + dialog
 *   - DependencyEditor.tsx   → "Add", "Create", "Depends On (1)" inside it
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SOURCE_SYSTEM = `Web Frontend ${NS}`;
const TARGET_SYSTEM = `Payments API ${NS}`;

// A dedicated read-only actor for the map-visibility regression test. Fresh
// self-registration yields a plain member whose default role carries
// `dependency.dependency.read` (`isDefault`; the map is part of it) but
// NO manage rule on any system — the exact cohort that lost all map edges.
const READONLY_MEMBER = {
  name: `Dep ReadOnly ${NS}`,
  email: `dep-readonly-${NS}@checkstack.local`,
  // Satisfies the register passwordSchema: >= 8 chars, upper, lower, number.
  password: "DepReadonlyPass123",
};

/**
 * Create a system through the Systems configure mode. The shared DB may already
 * hold systems from other parallel specs, so we always target the stable
 * header "Add System" button rather than any empty-state CTA.
 */
async function createSystem({
  page,
  name,
}: {
  page: import("@playwright/test").Page;
  name: string;
}): Promise<void> {
  await page.goto("/systems?configure=1");
  await expect(
    page.getByRole("heading", { name: "Systems", exact: true }),
  ).toBeVisible({ timeout: 30_000 });

  // The "New system" header link is always present once the page renders;
  // it opens the full-page "New system" editor, which returns to the list.
  await createSystemViaEditor({ page, name });
}

test.describe("dependency map", () => {
  test("renders the map page with its instructional header and graph toolbar", async ({
    page,
  }) => {
    await page.goto("/systems/map");

    // Page chrome always renders regardless of how many systems exist.
    await expect(
      page.getByRole("heading", { name: "Dependency map" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText(/How your systems depend on each other/),
    ).toBeVisible();

    // We must NOT be on the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Page not found");

    // The graph toolbar (the page's filter/control surface) renders its
    // action buttons regardless of whether any systems exist.
    await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Fit", exact: true }),
    ).toBeVisible();
    // Layout saves automatically: a status line, no Save button (UX critic M7).
    await expect(page.getByText("Layout saves automatically")).toBeVisible();

    // The legend (impact / direction key) is part of the toolbar surface.
    await expect(page.getByText("Legend")).toBeVisible();
  });

  test("reflects a dependency created between two systems", async ({ page }) => {
    // Prereq: two namespaced systems via the catalog UI.
    await createSystem({ page, name: SOURCE_SYSTEM });
    await createSystem({ page, name: TARGET_SYSTEM });

    // Dependencies are managed on the system hub's Dependencies tab. Reach
    // the hub from the management table: "Edit" opens the system's Settings
    // tab (where a system is edited) - the real user path.
    await page.goto("/systems?configure=1");
    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: `Edit ${SOURCE_SYSTEM}` }).click();
    await expect(page).toHaveURL(/\/systems\/[^/]+\/settings$/, { timeout: 30_000 });
    await expect(
      page.getByRole("heading", { name: SOURCE_SYSTEM }),
    ).toBeVisible({ timeout: 30_000 });

    // The hub's Dependencies tab renders the editor inline for managers.
    await page.getByRole("tab", { name: /^Dependencies/ }).click();
    const dialog = page.getByRole("main");

    // A system without edges shows the hub's empty state (the tab's
    // `emptyState`), whose "New dependency" call to action deep-links to the
    // tab with `?action=add`; that opens the editor's add form directly. (The
    // editor's own "Add" button only exists once the tab has edges.)
    await dialog.getByRole("link", { name: "New dependency" }).click();

    // Pick the target system as the upstream dependency in the searchable
    // "Which system does this one depend on?" picker.
    await pickResource({
      page,
      scope: dialog,
      label: /^Which system does this one depend on\?/,
      name: TARGET_SYSTEM,
    });

    await dialog.getByRole("button", { name: "Create" }).click();

    // The new upstream row renders under "Depends on", with a count of 1.
    await expect(
      dialog.locator("h4").filter({ hasText: "Depends on" }),
    ).toBeVisible();


    // The map now shows BOTH of our namespaced systems as graph nodes. The
    // shared DB may also contain systems created by other parallel specs, so
    // we only assert that OUR systems are present (never a global count).
    await page.goto("/systems/map");
    await expect(
      page.getByRole("heading", { name: "Dependency map" }),
    ).toBeVisible({ timeout: 30_000 });

    await expect(page.getByRole("main").getByText(SOURCE_SYSTEM)).toBeVisible();
    await expect(page.getByRole("main").getByText(TARGET_SYSTEM)).toBeVisible();

    // A connected node renders its directional footer; the dependency wired the
    // source's "depends" count and the target's "used by" count. Other specs'
    // nodes may also render these labels, so scope to "first" presence only.
    await expect(page.getByText("depends").first()).toBeVisible();
    await expect(page.getByText("used by").first()).toBeVisible();

    // Sanity for the read-only regression test below: the admin DOES get a
    // rendered React Flow edge element, proving the locator is the right
    // primitive before we assert it for the member. Attachment (not
    // visibility) is the signal: React Flow only creates the edge element
    // when it can resolve both handles, and Playwright's visibility check
    // false-negatives on SVG edges (a horizontal edge path has a zero-height
    // bounding box and reads as "hidden" even when painted).
    await expect(page.locator(".react-flow__edge").first()).toBeAttached();

    // The map opens at a size at which the text in a box can be read.
    const zoom = () =>
      page.locator(".react-flow__viewport").evaluate(
        (viewport) => new DOMMatrix(getComputedStyle(viewport).transform).a,
      );
    await expect.poll(zoom).toBeGreaterThanOrEqual(0.7);
    // Systems nothing connects are named in a closed list, not drawn.
    for (const node of await page.locator(".react-flow__node").all()) {
      await expect(node).toContainText(/Depends on/i);
    }
  });

  test("a phone opens the list, with the map one tap away", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/systems/map");
    const row = page
      .getByTestId("dependency-list")
      .getByRole("listitem")
      .filter({ hasText: `Depends on ${TARGET_SYSTEM}` });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".react-flow")).toHaveCount(0);
    await page.getByRole("radio", { name: "Map" }).click();
    await expect(page.locator(".react-flow__edge").first()).toBeAttached({ timeout: 30_000 });
  });

  test("the actions in the header of a system share one line on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/systems?configure=1");
    await page
      .getByRole("button", { name: `Edit ${SOURCE_SYSTEM}` })
      .first()
      .click({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: SOURCE_SYSTEM })).toBeVisible({ timeout: 30_000 });
    // The assistant's button is there only when there is an AI connection.
    const tops: number[] = [];
    for (const name of [/^Follow/, "Ask the assistant", /^More actions/]) {
      const button = page.getByRole("main").getByRole("button", { name }).first();
      if (!(await button.isVisible())) continue;
      const box = await button.boundingBox();
      if (box) tops.push(Math.round(box.y));
    }
    expect(tops.length).toBeGreaterThanOrEqual(2);
    expect(new Set(tops).size).toBe(1);
  });

  test("shows edges to a read-only member without manage access on any system", async ({
    browser,
  }) => {
    // Regression guard: React Flow silently drops every edge whose source node
    // has no source handle, and the source handle used to be rendered only for
    // systems the user may MANAGE. A plain member (read + map access via the
    // default role, no manage grants) therefore saw all system nodes but ZERO
    // edges. The handle must always render; manage access gates only
    // drag-to-connect (see SystemNode.tsx).
    //
    // Registration + a second context is a long flow; give it room.
    test.setTimeout(120_000);

    // Self-register a dedicated namespaced member in a fresh context (the
    // rlac-team-scoped.spec.ts pattern), so this never depends on or perturbs
    // the shared MEMBER session used by permissions.spec.ts. newContext()
    // inherits the project's `use.storageState` (the admin session), so start
    // it explicitly session-less.
    const memberContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const memberPage = await memberContext.newPage();
    try {
      await memberPage.goto("/auth/register");
      await expect(
        memberPage.getByRole("heading", { name: "Sign up" }),
      ).toBeVisible({ timeout: 30_000 });
      await memberPage.locator("#name").fill(READONLY_MEMBER.name);
      await memberPage.locator("#email").fill(READONLY_MEMBER.email);
      await memberPage.locator("#password").fill(READONLY_MEMBER.password);
      await memberPage.getByRole("button", { name: "Create account" }).click();
      await memberPage.waitForURL((url) => url.pathname === "/", {
        timeout: 30_000,
      });
      await expect(
        memberPage.getByRole("button", { name: READONLY_MEMBER.name }),
      ).toBeVisible({ timeout: 30_000 });

      // The member reaches the map (the dependency read rule is a default one) and sees the
      // system nodes created by the previous test.
      await memberPage.goto("/systems/map");
      await expect(
        memberPage.getByRole("heading", { name: "Dependency map" }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(memberPage.getByRole("main").getByText(SOURCE_SYSTEM)).toBeVisible({
        timeout: 30_000,
      });
      await expect(memberPage.getByRole("main").getByText(TARGET_SYSTEM)).toBeVisible();

      // THE regression assertion: at least one edge element is rendered. The
      // member manages no system at all, so before the fix React Flow created
      // ZERO edge elements here (every source handle was missing) — including
      // the edge between our two namespaced systems, which is guaranteed to
      // exist from the previous serial test. Attachment is the signal (see the
      // admin sanity assertion above for why not `toBeVisible`).
      await expect(
        memberPage.locator(".react-flow__edge").first(),
      ).toBeAttached({ timeout: 30_000 });
    } finally {
      await memberContext.close();
    }
  });
});
