import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { addMemberToOpenTeam, createTeamAndOpen } from "./support/teams";
import { listOf } from "./support/lists";

/**
 * RLAC / team-scoped GROUPS & ENVIRONMENTS, end to end through the UI.
 *
 * Proves the "system creators can also create groups & environments" self-service
 * feature: a plain member (NO global manage rule) whose team is granted the
 * SYSTEM create-capability (the "Members may create Systems" toggle) can then, via the
 * `create.alsoAcceptCreatorOf` sibling gate:
 *
 *  - reach `/systems?configure=1` (create capability unlocks the surface);
 *  - see and use "New group" / "New environment" (the create verdict is true for a
 *    system creator, even with no group/environment grant of its own);
 *  - create a group and an environment, owned by their team (single-team members
 *    auto-own on the backend);
 *  - manage (delete) ONLY what they own: an admin-owned group is still VISIBLE
 *    (reads stay public) but offers the member no delete action (per-row
 *    `useResourceAccess` gating, matching the backend's per-instance manage check).
 *
 * Runs in the `chromium` (admin) project: seeds as admin, registers its OWN
 * namespaced member in a fresh context, grants live per request (member reload).
 */

test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const TEAM_NAME = `RLAC GE Team-${NS}`;
const ADMIN_GROUP = `RLAC Admin Group-${NS}`;
const MEMBER_GROUP = `RLAC Member Group-${NS}`;
const MEMBER_ENV = `RLAC Member Env-${NS}`;
const MEMBER = {
  name: `RLAC GE Member-${NS}`,
  email: `rlac-ge-member-${NS}@checkstack.local`,
  // Satisfies the register passwordSchema: >= 8 chars, upper, lower, number.
  password: "RlacMemberPass123",
};

const NAV = 60_000;

/** Self-register a fresh, non-admin member and land logged in. */
async function registerMember(page: Page): Promise<void> {
  await page.goto("/auth/register", { timeout: NAV });
  await expect(
    page.getByRole("heading", { name: "Sign up" }),
  ).toBeVisible({ timeout: NAV });
  await page.locator("#name").fill(MEMBER.name);
  await page.locator("#email").fill(MEMBER.email);
  await page.locator("#password").fill(MEMBER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: NAV });
  await expect(page.getByRole("button", { name: MEMBER.name })).toBeVisible({
    timeout: NAV,
  });
}

/** Create a group through the catalog Groups tab (works for admin and member). */
async function createGroup(page: Page, name: string): Promise<void> {
  await page.goto("/systems?configure=1", { timeout: NAV });
  await expect(
    page.getByRole("heading", { name: "Systems", exact: true }),
  ).toBeVisible({ timeout: NAV });
  await page.goto("/systems/groups");

  // The empty list's CTA and the header action are the same ONE "New group".
  await page.getByRole("button", { name: "New group" }).click();

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "New group" }),
  ).toBeVisible();
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: NAV });
  await expect(listOf(page).getByText(name)).toBeVisible({
    timeout: NAV,
  });
}

test("a system-creator team may also create & manage its own groups and environments", async ({
  page,
  browser,
}) => {
  // Long multi-actor flow (admin seed + member register + team grant + verify
  // across a second context), well past the 30s default.
  test.setTimeout(120_000);

  // --- ADMIN: seed a group the member must NOT be able to manage ----------
  await createGroup(page, ADMIN_GROUP);

  // --- MEMBER: register a dedicated non-admin in a fresh context -----------
  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  try {
    await registerMember(memberPage);

    // Baseline: with no grant, the member cannot reach catalog management.
    await memberPage.goto("/systems?configure=1", { timeout: NAV });
    await expect(memberPage.getByText("Access denied")).toBeVisible({
      timeout: NAV,
    });

    // --- ADMIN: team + member + grant the SYSTEM create capability ---------
    await page.goto("/settings/access/teams", { timeout: NAV });
    await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible({
      timeout: NAV,
    });
    await createTeamAndOpen({ page, teamName: TEAM_NAME });
    await addMemberToOpenTeam({ page, member: MEMBER });

    // Grant ONLY the System create-capability (a toggle under "What members may create").
    // The member gets NO group/environment grant of its own - the sibling gate
    // (`create.alsoAcceptCreatorOf: ["catalog.system"]`) is what must authorize
    // creating groups/environments.
    const systemToggle = page.getByRole("switch", {
      name: "Members may create Systems",
    });
    await expect(systemToggle).toBeVisible({ timeout: NAV });
    await systemToggle.click();
    await page.getByRole("button", { name: "Save changes" }).click();
    // Nothing left to save: the change is stored.
    await expect(page.getByRole("button", { name: "Save changes" })).toBeHidden({ timeout: NAV });
    await expect(systemToggle).toBeChecked({ timeout: NAV });

    // --- MEMBER: the system-create grant unlocks group/env self-service ----
    // Catalog management is now reachable (was Access Denied above).
    await memberPage.goto("/systems?configure=1", { timeout: NAV });
    await expect(
      memberPage.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: NAV });

    // Create a GROUP as the member (single-team owner auto-assigns on the
    // backend). "New group" is offered purely via the sibling create gate.
    await createGroup(memberPage, MEMBER_GROUP);

    // Manage-scope: the member owns MEMBER_GROUP (delete offered) but NOT
    // ADMIN_GROUP - which is still VISIBLE (reads are public) yet offers no
    // delete action (per-row gating; the backend would reject the delete too).
    const groupsTable = listOf(memberPage);
    await expect(groupsTable.getByText(ADMIN_GROUP)).toBeVisible();
    await memberPage
      .getByRole("button", { name: `More actions for ${MEMBER_GROUP}`, exact: true })
      .first()
      .click();
    await expect(
      memberPage.getByRole("menuitem", { name: "Delete" }),
    ).toBeVisible();
    await memberPage.keyboard.press("Escape");
    await expect(
      memberPage.getByRole("button", {
        name: `More actions for ${ADMIN_GROUP}`,
        exact: true,
      }),
    ).toHaveCount(0);

    // Create an ENVIRONMENT as the member via the same sibling gate.
    await memberPage.goto("/systems/environments");
    await memberPage.getByRole("button", { name: "New environment" }).click();
    // The full-page environment editor; saving returns to the list.
    const envEditor = memberPage.getByRole("main");
    await expect(
      envEditor.getByRole("heading", { name: "New environment" }),
    ).toBeVisible({ timeout: NAV });
    await envEditor.locator("#environment-name").fill(MEMBER_ENV);
    await envEditor
      .getByRole("button", { name: "Create environment" })
      .click();
    await expect(memberPage).toHaveURL(/\/systems\/environments$/, {
      timeout: NAV,
    });
    // The member's environment lands and is theirs to manage (delete offered).
    await expect(
      listOf(memberPage).getByText(MEMBER_ENV),
    ).toBeVisible({ timeout: NAV });
    await memberPage
      .getByRole("button", { name: `More actions for ${MEMBER_ENV}`, exact: true })
      .first()
      .click();
    await expect(
      memberPage.getByRole("menuitem", { name: "Delete" }),
    ).toBeVisible();
  } finally {
    await memberContext.close();
  }
});
