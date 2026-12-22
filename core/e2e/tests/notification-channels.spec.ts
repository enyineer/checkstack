import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * Browser verification of the notification CHANNELS UI, with screenshots.
 *
 * Three surfaces, all against a real backend + database (the boot-once harness):
 *  1. A team's page (Settings > Teams and access > a team): the "Channels" card
 *     (a real, unverified team channel seeded through the API) and the
 *     "Following" card (a system followed for the team through the real
 *     "Follow for a team" control in a Follow menu).
 *  2. Settings > Personal > Notifications: the "Your channels" identity panel
 *     for a personal channel (Backstage), which nothing is sent to until the
 *     person connects.
 *  3. Settings > Organization > Notification routing: the channel list, and
 *     the Backstage setup page with its admin ChannelIdentityAdminPanel.
 *
 * Every fixture is created through the real authenticated oRPC API (the same
 * calls the UI makes) so the specs assert REAL data, not mocks. The one team
 * channel is a Backstage group on a strategy with no base URL configured:
 * creating it only attempts a verification code, which fails before any network
 * call, so NO notification is sent to a real service.
 *
 * Serial + data-isolated: namespaced names, no global assertions. Runs as the
 * admin (the first-run user created by auth.setup.ts).
 */
test.describe.configure({ mode: "serial" });

// Light theme at the screenshot size, whatever the OS / other specs leave.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const TEAM_NAME = `Channels E2E Team ${NS}`;
const SYSTEM_NAME = `Channels E2E System ${NS}`;
const TEAM_CHANNEL_NAME = `#team-alerts-${NS}`;

const BACKSTAGE_STRATEGY = "notification-backstage.backstage";
/**
 * A Backstage team channel is a catalog group. Creating it only attempts a
 * verification code, and the Backstage strategy is unconfigured (no base URL),
 * so it fails without any network call: nothing is ever sent anywhere.
 */
const TEAM_GROUP_REF = "group:default/platform";

const NAV = 30_000;

let teamId = "";
let systemId = "";

/** Call an oRPC procedure and unwrap its `{ json }` envelope. */
async function orpc<T = Record<string, unknown>>({
  request,
  plugin,
  proc,
  input,
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input ?? {} },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({
  page,
  name,
  fullPage = false,
}: {
  page: Page;
  name: string;
  fullPage?: boolean;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage });
}

/** Pin the theme to Light through the UI so screenshots are deterministic. */
async function setLightTheme({ page }: { page: Page }): Promise<void> {
  await page.goto("/settings/appearance", { waitUntil: "load" });
  const group = page.getByRole("radiogroup", { name: "Theme" });
  await expect(group).toBeVisible({ timeout: NAV });
  const light = group.getByRole("radio", { name: "Light" });
  await light.click();
  await expect(light).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).toHaveClass(/(^|\s)light(\s|$)/);
}

/** Open a team from the Teams settings list by its (namespaced) name. */
async function openTeam({ page, teamName }: { page: Page; teamName: string }): Promise<void> {
  await page.goto("/settings/access/teams", { waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible({
    timeout: NAV,
  });
  await expect(async () => {
    const row = page.getByRole("row", { name: new RegExp(teamName) });
    if (!(await row.isVisible().catch(() => false))) {
      await page.reload();
    }
    await row.getByRole("button", { name: teamName, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: teamName, level: 2 }),
    ).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: NAV });
}

test("seed: theme, team, system, personal + team channels via the API", async ({
  page,
}) => {
  await setLightTheme({ page });

  // The admin (and its id, to be made a manager of the team it creates).
  const profile = await orpc<{ id: string }>({
    request: page.request,
    plugin: "auth",
    proc: "getCurrentUserProfile",
  });
  expect(profile.id).toBeTruthy();

  // A team, with the admin as a manager so the "Follow for a team" control
  // offers it.
  const team = await orpc<{ id: string }>({
    request: page.request,
    plugin: "auth",
    proc: "createTeam",
    input: { name: TEAM_NAME, description: "Channels UI e2e" },
  });
  teamId = team.id;
  await orpc({
    request: page.request,
    plugin: "auth",
    proc: "addTeamManager",
    input: { teamId, userId: profile.id },
  });

  // A system OWNED by the team (createSystem writes the team grant), so the
  // team may read it and a follow is accepted.
  const system = await orpc<{ id: string }>({
    request: page.request,
    plugin: "catalog",
    proc: "createSystem",
    input: { name: SYSTEM_NAME, teamId },
  });
  systemId = system.id;

  // Turn on the personal identity channel, which also serves team channels.
  await orpc({
    request: page.request,
    plugin: "notification",
    proc: "updateDeliveryStrategy",
    input: { strategyId: BACKSTAGE_STRATEGY, enabled: true },
  });

  // A team channel (a Backstage group). Creating it only tries to send a
  // verification code; with no Backstage base URL configured that fails
  // without any network call, so the row lands in its real "Waiting for code"
  // state and nothing is ever sent anywhere.
  const channel = await orpc<{ id: string }>({
    request: page.request,
    plugin: "notification",
    proc: "createTeamChannel",
    input: {
      teamId,
      strategyQualifiedId: BACKSTAGE_STRATEGY,
      name: TEAM_CHANNEL_NAME,
      address: { entityRef: TEAM_GROUP_REF },
    },
  });
  expect(channel.id).toBeTruthy();
});

test("Follow for a team: a system is followed for the team from its Follow menu", async ({
  page,
}) => {
  await page.goto(`/systems/${systemId}`, { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: SYSTEM_NAME, level: 1 }),
  ).toBeVisible({ timeout: NAV });

  // Open the Follow menu via its settings chevron (the primary button would
  // follow everything for the admin).
  await page
    .getByRole("button", { name: `Follow settings: ${SYSTEM_NAME}` })
    .click();

  const menu = page.getByRole("dialog");
  await expect(menu.getByText("Follow for a team")).toBeVisible({ timeout: NAV });

  // The team the admin manages is offered; follow the system for it.
  const teamBox = menu.getByRole("checkbox", { name: TEAM_NAME });
  await expect(teamBox).toBeVisible();
  await expect(teamBox).not.toBeChecked();
  await teamBox.click();
  await expect(teamBox).toBeChecked({ timeout: NAV });

  await shot({ page, name: "channels-02-follow-for-a-team" });

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
});

test("team page: the Channels card shows the channel and the Following card the system", async ({
  page,
}) => {
  await openTeam({ page, teamName: TEAM_NAME });

  // --- Channels card: real seeded channel, no error ---
  const channelsCard = page
    .locator("div")
    .filter({ hasText: "Shared destinations for" })
    .last();
  await expect(
    page.getByRole("heading", { name: "Channels" }),
  ).toBeVisible({ timeout: NAV });
  await expect(channelsCard.getByText(TEAM_CHANNEL_NAME)).toBeVisible({
    timeout: NAV,
  });
  // Unverified: it waits for its code before it receives anything.
  await expect(channelsCard.getByText("Waiting for code")).toBeVisible();
  // The genuine empty state must NOT show while a channel exists.
  await expect(
    channelsCard.getByText("This team has no channels yet."),
  ).toHaveCount(0);

  // --- Following card: the system followed through the UI action ---
  const followingCard = page
    .locator("div")
    .filter({ hasText: "What the team's channels hear about" })
    .last();
  await expect(
    page.getByRole("heading", { name: "Following" }),
  ).toBeVisible({ timeout: NAV });
  await expect(followingCard.getByText(SYSTEM_NAME)).toBeVisible({ timeout: NAV });
  await expect(
    followingCard.getByText("The team does not follow anything yet."),
  ).toHaveCount(0);

  // No error / access states anywhere on the page.
  await expect(page.getByText("The app hit an unexpected error")).toHaveCount(0);
  await expect(page.getByText("Access denied")).toHaveCount(0);
  await expect(page.getByText(/could not be loaded/i)).toHaveCount(0);

  await channelsCard.scrollIntoViewIfNeeded();
  await shot({ page, name: "channels-01-team-channels-and-following" });
});

test("team page: Add channel opens the full-page setup, whose steps wait for each other", async ({
  page,
}) => {
  await openTeam({ page, teamName: TEAM_NAME });
  await page.getByRole("button", { name: "Add channel" }).click();

  await expect(page).toHaveURL(
    new RegExp(`/notifications/teams/${teamId}/channels/new`),
    { timeout: NAV },
  );
  await expect(
    page.getByRole("heading", { name: `Add channel for ${TEAM_NAME}`, level: 1 }),
  ).toBeVisible({ timeout: NAV });

  // Type first: the later steps show a hint instead of their form.
  await expect(page.getByRole("radiogroup", { name: "Channel type" })).toBeVisible();
  await expect(page.getByText("Choose a type first")).toBeVisible();
  await expect(page.getByText("Send the code first").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();

  // Choosing a type opens the destination step.
  await page.getByRole("radio", { name: /Backstage/ }).click();
  await expect(page.getByLabel("Name")).toBeVisible({ timeout: NAV });
  await expect(page.getByText("Choose a type first")).toHaveCount(0);
  await shot({ page, name: "channels-05-add-team-channel" });

  // Nothing was typed that matters: Cancel returns to the team page.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/settings\/access\/teams\?team=/, { timeout: NAV });
});

test("team page: Edit opens the channel's page with the type fixed and its code step", async ({
  page,
}) => {
  await openTeam({ page, teamName: TEAM_NAME });
  await page
    .getByRole("button", { name: `Edit ${TEAM_CHANNEL_NAME}` })
    .click();

  await expect(page).toHaveURL(
    new RegExp(`/notifications/teams/${teamId}/channels/[0-9a-f-]+`),
    { timeout: NAV },
  );
  await expect(
    page.getByRole("heading", { name: TEAM_CHANNEL_NAME, level: 1 }),
  ).toBeVisible({ timeout: NAV });
  // The type is fixed (no picker); the unconfirmed channel offers its code.
  await expect(page.getByRole("radiogroup", { name: "Channel type" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Verify" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send code" }).first()).toBeVisible();
  await expect(page.getByText("The app hit an unexpected error")).toHaveCount(0);
  await shot({ page, name: "channels-06-edit-team-channel" });
});

test("personal notifications: the Your channels identity panel renders for Backstage", async ({
  page,
}) => {
  await page.goto("/settings/notifications", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Your channels" }),
  ).toBeVisible({ timeout: NAV });

  // The personal channel card with its identity panel (nothing sent until the
  // person connects).
  await expect(page.getByText("Backstage", { exact: true })).toBeVisible({
    timeout: NAV,
  });
  const identityLabel = page.getByText("Enter your Backstage user");
  await expect(identityLabel).toBeVisible({ timeout: NAV });

  // The channel has no connected identity yet, so the status is the honest
  // "Not connected", never an error.
  await expect(page.getByText("Not connected")).toBeVisible();
  await expect(page.getByText("The app hit an unexpected error")).toHaveCount(0);

  await identityLabel.scrollIntoViewIfNeeded();
  await shot({ page, name: "channels-03-personal-your-channels-identity" });
});

test("admin notification routing: the channel list links to the Backstage setup page", async ({
  page,
}) => {
  await page.goto("/settings/notification-routing", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Notification routing", level: 1 }),
  ).toBeVisible({ timeout: NAV });

  // Backstage was switched on by the seed but never configured (no base URL or
  // token saved). Missing required settings win over the on/off switch, so
  // its row reads "Not configured" and offers "Set up" rather than "Edit".
  const row = page.getByRole("listitem").filter({ hasText: "Backstage" });
  await expect(row.getByText("Not configured")).toBeVisible({ timeout: NAV });
  await row.getByRole("link", { name: "Set up Backstage" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/settings/notification-routing/channel/${BACKSTAGE_STRATEGY}$`),
  );
  await expect(
    page.getByRole("heading", { name: "Backstage", level: 1 }),
  ).toBeVisible({ timeout: NAV });
  await expect(page.getByText("The app hit an unexpected error")).toHaveCount(0);
});

test("channel setup page: the ChannelIdentityAdminPanel renders for Backstage", async ({
  page,
}) => {
  await page.goto(
    `/settings/notification-routing/channel/${BACKSTAGE_STRATEGY}`,
    { waitUntil: "load" },
  );
  await expect(
    page.getByRole("heading", { name: "Backstage", level: 1 }),
  ).toBeVisible({ timeout: NAV });

  const heading = page.getByRole("heading", {
    name: "How people connect to Backstage",
  });
  await expect(heading).toBeVisible({ timeout: NAV });

  // The directory matching form and coverage line render with real values.
  await expect(
    page.getByText("Suggestions from the Backstage directory"),
  ).toBeVisible();
  await expect(page.getByText("Coverage", { exact: true })).toBeVisible();
  await expect(page.getByText(/0 connected, 0 waiting to confirm/)).toBeVisible();
  // Sign-in is offered but not configured, stated plainly (no error).
  await expect(
    page.getByRole("heading", { name: "Sign in with Backstage" }),
  ).toBeVisible();
  await expect(page.getByText("The app hit an unexpected error")).toHaveCount(0);

  // Bring the whole panel into the 1440x900 frame.
  await heading.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot({ page, name: "channels-04-admin-channel-identity-panel" });
});
