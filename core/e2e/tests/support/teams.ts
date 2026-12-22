import { expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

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
  await createDialog.getByRole("button", { name: "Create", exact: true }).click();
  // The dialog closes only in the create mutation's onSuccess, so waiting for
  // it proves the POST completed (a reload below must not cancel it).
  await expect(createDialog).toBeHidden({ timeout: NAV });

  // The teams list can lag the create; reload if the row has not appeared
  // rather than waiting on a refetch that may already have settled elsewhere.
  await expect(async () => {
    const row = page.getByRole("row", { name: new RegExp(teamName) });
    if (!(await row.isVisible().catch(() => false))) {
      await page.reload();
    }
    await row.getByRole("button", { name: teamName, exact: true }).click();
    // SHORT: inside a `toPass` loop, so it must fail fast enough to retry.
    await expect(
      // The team opens inside the "Teams and access" page (its one h1), titled
      // at level 2.
      page.getByRole("heading", { name: teamName, level: 2 }),
    ).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: NAV });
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
  // Durable outcome, not the auto-dismissing toast: the member is now listed.
  await expect(page.getByText(member.email, { exact: false })).toBeVisible({
    timeout: NAV,
  });
}
