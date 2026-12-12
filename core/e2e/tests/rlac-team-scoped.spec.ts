import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { addMemberToOpenTeam, createTeamAndOpen } from "./support/teams";

/**
 * RLAC / team-scoped access, end to end through the UI.
 *
 * Proves that a plain member (NO global manage rule) who is added to a team that
 * is granted MANAGE on ONE system can then reach the management surfaces and act
 * on ONLY that system - the behaviour the platform's capability gating and
 * picker filtering are supposed to deliver:
 *
 *  - before any grant, the member is blocked from `/systems?configure=1` and
 *    the Incidents page shows no "Report incident" action - capability
 *    gating;
 *  - after the grant, the member can reach catalog management and the incidents
 *    surface (`useCanAccessType` / `manageCapability`);
 *  - the incident "Affected systems" picker offers ONLY the granted system, not
 *    the other one (`useResourceAccess` picker filtering, matching the backend's
 *    per-system authorization);
 *  - the member can actually create the incident, with the owning team
 *    auto-selected (the owning-team-required fix), and the backend accepts it.
 *
 * Runs in the `chromium` (admin) project: the test seeds as the admin, then
 * registers its OWN namespaced member in a fresh context so it never depends on
 * (or perturbs) the shared MEMBER session used by `permissions.spec.ts`. Team
 * grants are resolved live per request, so the member only needs to reload to
 * pick up the new access.
 */

test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYS_MANAGED = `RLAC Managed-${NS}`;
const SYS_OTHER = `RLAC Other-${NS}`;
const TEAM_NAME = `RLAC Team-${NS}`;
const INCIDENT_TITLE = `RLAC incident-${NS}`;
const MEMBER = {
  name: `RLAC Member-${NS}`,
  email: `rlac-member-${NS}@checkstack.local`,
  // Satisfies the register passwordSchema: >= 8 chars, upper, lower, number.
  password: "RlacMemberPass123",
};

const NAV = 60_000;

/** Create a catalog system as the admin. */
async function createSystem(page: Page, name: string): Promise<void> {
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
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Add system" }).click();
  await expect(page.getByRole("table").getByText(name)).toBeVisible({
    timeout: NAV,
  });
}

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
  await expect(
    page.getByRole("button", { name: MEMBER.name }),
  ).toBeVisible({ timeout: NAV });
}

test("a team member manages only the systems their team is granted", async ({
  page,
  browser,
}) => {
  // This is a long multi-actor flow (seed two systems, register a member, build
  // a team + grant, then verify across a second context), well past the 30s
  // default. Give it room.
  test.setTimeout(120_000);

  // --- ADMIN: seed two systems -------------------------------------------
  await createSystem(page, SYS_MANAGED);
  await createSystem(page, SYS_OTHER);

  // --- MEMBER: register a dedicated non-admin in a fresh context ----------
  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  try {
    await registerMember(memberPage);

    // Baseline: with no grant, the member cannot reach catalog management.
    // The Incidents page is read-gated and visible to everyone, but a
    // non-manager gets no "Report incident" action on it.
    await memberPage.goto("/systems?configure=1", { timeout: NAV });
    await expect(memberPage.getByText("Access denied")).toBeVisible({
      timeout: NAV,
    });
    await memberPage.goto("/incidents", { timeout: NAV });
    await expect(
      memberPage.getByRole("heading", { name: "Incidents", exact: true }),
    ).toBeVisible({ timeout: NAV });
    await expect(
      memberPage.getByRole("button", { name: "Report incident" }),
    ).toHaveCount(0);

    // --- ADMIN: create a team, add the member, grant MANAGE on SYS_MANAGED --
    await page.goto("/settings/access/teams", { timeout: NAV });
    await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible({
      timeout: NAV,
    });
    await createTeamAndOpen({ page, teamName: TEAM_NAME });
    await addMemberToOpenTeam({ page, member: MEMBER });

    // Grant MANAGE on SYS_MANAGED from the team page's "Systems this team
    // looks after" section. A new system defaults to the Editor role (manage).
    // Type char-by-char so the debounced search-as-you-type fires, and wait for
    // the result to render before clicking it.
    const resourceSearch = page.getByPlaceholder("Search systems by name");
    await resourceSearch.click();
    await resourceSearch.pressSequentially(SYS_MANAGED, { delay: 30 });
    const grantResult = page.getByRole("option", {
      name: SYS_MANAGED,
      exact: true,
    });
    await expect(grantResult).toBeVisible({ timeout: 15_000 });
    await grantResult.click();
    await expect(page.getByText("System added to the team")).toBeVisible({
      timeout: NAV,
    });

    // --- MEMBER: the grant unlocks exactly the granted system --------------
    // Catalog management is now reachable (was Access Denied above).
    await memberPage.goto("/systems?configure=1", { timeout: NAV });
    await expect(
      memberPage.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: NAV });

    // Per-resource NEGATIVE path: the member can act on ONLY the system their
    // team manages. Both systems are readable and listed, but the granted one
    // has edit/delete row actions while the non-granted one has NONE (per-row
    // `useResourceAccess` gating; the backend would reject an edit too).
    await expect(
      memberPage
        .getByRole("button", { name: `Edit ${SYS_MANAGED}`, exact: true })
        .first(),
    ).toBeVisible({ timeout: NAV });
    await expect(
      memberPage.getByRole("button", { name: `Edit ${SYS_OTHER}`, exact: true }),
    ).toHaveCount(0);

    // The create action now shows via capability gating.
    await memberPage.goto("/incidents", { timeout: NAV });
    const reportButton = memberPage.getByRole("button", {
      name: "Report incident",
      exact: true,
    });
    await expect(reportButton).toBeVisible({ timeout: NAV });

    // The "Affected systems" picker offers ONLY the managed system.
    await reportButton.click();
    const incidentDialog = memberPage.getByRole("dialog");
    await expect(
      incidentDialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible();
    // The picker searches on the server, scoped to what the caller may use:
    // searching this run's namespace (both systems match it) offers the
    // managed system and never the other one. The option list is a portaled
    // popover, so its options are located on the page.
    const systemsField = incidentDialog.getByRole("combobox", {
      name: /Affected systems/,
    });
    await systemsField.fill(NS);
    const managedOption = memberPage.getByRole("option", {
      name: SYS_MANAGED,
      exact: true,
    });
    await expect(managedOption).toBeVisible({ timeout: NAV });
    await expect(memberPage.getByRole("option", { name: SYS_OTHER })).toHaveCount(0);

    // And the member can create it: the owning team auto-selects (their only
    // eligible owner), and the backend - which requires manage on the system -
    // accepts it.
    await managedOption.click();
    await expect(
      incidentDialog
        .getByRole("list", { name: "Selected systems" })
        .getByText(SYS_MANAGED, { exact: true }),
    ).toBeVisible();
    await systemsField.press("Tab");
    await incidentDialog.getByLabel("Title").fill(INCIDENT_TITLE);
    await incidentDialog
      .getByRole("button", { name: "Report incident", exact: true })
      .click();
    await expect(incidentDialog).toBeHidden({ timeout: NAV });
    // The new incident opens on its own page.
    await expect(
      memberPage.getByRole("heading", { name: INCIDENT_TITLE }),
    ).toBeVisible({ timeout: NAV });
  } finally {
    await memberContext.close();
  }
});
