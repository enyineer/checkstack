import { expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { listRow } from "./lists";

const NAV = 30_000;

/**
 * Admin flow shared by the RLAC specs: create a team on Settings > Teams and
 * open its page (the team's page is where members, systems and grants live).
 * The page must already be on `/settings/access/teams`.
 */
export async function createTeamAndOpen({
  page,
  teamName,
}: {
  page: Page;
  teamName: string;
}): Promise<void> {
  await page.getByRole("button", { name: "New team" }).click();
  const createDialog = page.getByRole("dialog");
  await expect(
    createDialog.getByRole("heading", { name: "New team" }),
  ).toBeVisible();
  await createDialog.getByLabel("Name").fill(teamName);
  await createDialog.getByRole("button", { name: "Create team", exact: true }).click();
  // The dialog closes only in the create mutation's onSuccess, so waiting for
  // it proves the POST completed (a reload below must not cancel it).
  await expect(createDialog).toBeHidden({ timeout: NAV });

  // The create refreshes the list.
  await openTeam({ page, teamName });
}

/**
 * Open a team from the list on Settings > Teams.
 *
 * No reload and no second attempt: an open team replaces the list, so a retry
 * would wait for a row that is gone.
 */
export async function openTeam({
  page,
  teamName,
}: {
  page: Page;
  teamName: string;
}): Promise<void> {
  await listRow({ page, text: teamName })
    .getByRole("link", { name: teamName, exact: true })
    .click({ timeout: NAV });
  // The team opens inside the "Teams and access" page (its one h1), titled at
  // level 2.
  await expect(
    page.getByRole("heading", { name: teamName, level: 2 }),
  ).toBeVisible({ timeout: NAV });
}

/** Add a user to the open team page by email (combobox results are listbox options). */
export async function addMemberToOpenTeam({
  page,
  member,
}: {
  page: Page;
  member: { name: string; email: string };
}): Promise<void> {
  await page.getByPlaceholder("Add a user by name or email").fill(member.email);
  await page.getByRole("option", { name: new RegExp(member.name) }).click();
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  // Durable outcome, not the auto-dismissing toast: the member is now listed.
  await expect(page.getByRole("button", { name: `Remove ${member.name} from team` })).toBeVisible({
    timeout: NAV,
  });
}
