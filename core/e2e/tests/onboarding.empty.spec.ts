import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Onboarding / empty-state assertions that require a PRISTINE database.
 *
 * The e2e suite runs on a boot-once model: a single backend/Postgres is booted
 * for the whole run, and the data specs are data-isolated so they can run in
 * parallel. This file is different - every test here asserts the brand-new,
 * nothing-created-yet onboarding state ("No systems yet", "No secrets yet",
 * "No teams found.", etc.). Those assertions are only true while the DB is
 * empty, so this file runs in the boot-once `empty-state` project: a pristine
 * DB with the admin onboarded and nothing else created, scheduled BEFORE any
 * data spec (the parallel data specs depend on the `empty-state` project, so it
 * completes first while the DB is still empty).
 *
 * Every test below CREATES NOTHING - it only navigates and asserts the empty /
 * onboarding / CTA state. There is intentionally no
 * `test.describe.configure({ mode: "serial" })`: these are read-only and
 * order-independent. Selectors and timeouts are copied verbatim from the
 * pre-conversion per-domain specs (catalog, incident, automation, secrets,
 * announcement, slo, healthcheck, satellite, auth, status-page, maintenance).
 */

const NAV_TIMEOUT = 30_000;

test.describe("Catalog (empty state)", () => {
  test("browse shows the empty catalog state with a link to management", async ({
    page,
  }) => {
    await page.goto("/systems", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible();

    // Onboarding empty state for a brand-new, system-less catalog.
    await expect(page.getByText("No systems yet")).toBeVisible();

    // The empty state offers a CTA into catalog management that opens the
    // add-system editor directly.
    const addFirst = page.getByRole("link", {
      name: "Add your first system",
    });
    await expect(addFirst).toBeVisible();
    await expect(addFirst).toHaveAttribute(
      "href",
      "/systems?configure=1&action=create",
    );

    // The header carries the edit entry points for managers: the
    // Configure toggle and "Add system".
    await expect(page.getByRole("button", { name: "Configure" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Add system", exact: true }),
    ).toHaveAttribute("href", "/systems?configure=1&action=create");

    // Following the CTA lands on management with the create dialog open.
    await addFirst.click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "Create system" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
  });

  test("management page shows empty systems and groups states", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible();

    // The Systems tab (default) starts empty; "Add system" lives once, in
    // the page header.
    await expect(page.getByText("No systems yet")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Add system", exact: true }),
    ).toHaveCount(1);

    // The Groups tab starts empty too.
    await page.goto("/systems/groups");
    await expect(page.getByText("No groups yet")).toBeVisible();
  });
});

test.describe("Incidents (empty state)", () => {
  test("shows the empty incidents state on a fresh database", async ({
    page,
  }) => {
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Incidents", exact: true }),
    ).toBeVisible();

    // Empty state from IncidentsPage (EmptyState renders the title as a
    // paragraph, not a heading).
    await expect(page.getByText("No open incidents")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Report incident manually" }),
    ).toBeVisible();
  });
});

test.describe("Automations (empty state)", () => {
  test("list shows the empty state on a fresh install", async ({ page }) => {
    await page.goto("/automations");

    await expect(
      page.getByRole("heading", { name: "Automations", exact: true }),
    ).toBeVisible({ timeout: 20_000 });
    // The admin can manage, so the create affordance is present.
    await expect(
      page.getByRole("link", { name: "New automation" }),
    ).toBeVisible();
    // A manager's empty state teaches how to start instead of just saying "none".
    await expect(page.getByText("Automate your first response")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Start from a template" }),
    ).toBeVisible();
  });
});

test.describe("Secrets (empty state)", () => {
  test("shows the empty state with no secrets", async ({ page }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    // The page title and the list section are both "Secrets" headings; the
    // page title comes first in document order.
    await expect(
      page.getByRole("heading", { name: "Secrets", level: 1 }).first(),
    ).toBeVisible({ timeout: 30_000 });

    // The page's primary action opens the add dialog (local backend is
    // writable).
    await expect(
      page.getByRole("button", { name: "Add secret" }),
    ).toBeVisible();

    // Empty-state copy for a writable backend.
    await expect(
      page.getByText("No secrets yet. Add one to reference it as"),
    ).toBeVisible();
  });
});

test.describe("Announcements (empty state)", () => {
  test("shows the empty state when no announcements exist", async ({
    page,
  }) => {
    await page.goto("/settings/announcements", {
      waitUntil: "domcontentloaded",
    });

    // Page chrome: the settings shell titles the page from its descriptor
    // label ("Announcements"); the list card repeats the word, so take the
    // page-level heading.
    await expect(
      page.getByRole("heading", { name: "Announcements", level: 1 }).first(),
    ).toBeVisible({ timeout: 30_000 });

    // Empty state copy from the manage page (EmptyState renders the title as a
    // paragraph, not a heading).
    await expect(page.getByText("No announcements yet")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create your first announcement" }),
    ).toBeVisible();
  });
});

test.describe("SLOs (empty state)", () => {
  test("index renders its empty state when no SLOs exist", async ({ page }) => {
    await page.goto("/slos", { waitUntil: "domcontentloaded" });

    await expect(page.getByRole("heading", { name: "SLOs" })).toBeVisible({
      timeout: 30_000,
    });

    // Empty state copy from SlosPage. The shared EmptyState component
    // renders its title as a paragraph, not a heading.
    await expect(page.getByText("No SLOs yet")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create your first SLO" }),
    ).toBeVisible();

    // We must not have landed on the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Route not found");
  });

  test("the old management URL redirects to the SLOs index", async ({
    page,
  }) => {
    await page.goto("/slos/config", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/slos(\?|$)/, { timeout: 30_000 });
    await expect(page.getByText("No SLOs yet")).toBeVisible();
  });
});

test.describe("Health checks (empty state)", () => {
  test("config list shows the empty state before any checks exist", async ({
    page,
  }) => {
    await page.goto("/health-checks", { timeout: NAV_TIMEOUT });

    // Page chrome.
    await expect(
      page.getByRole("heading", { name: "Health Checks", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("button", { name: "Create Check" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Quick start" }),
    ).toBeVisible();
    await expect(page.getByRole("tab", { name: "Runs" })).toBeVisible();

    // ListEmptyState renders "No {resource} yet" (a styled <p>, not a heading)
    // plus the descriptive copy and a guided-setup CTA.
    await expect(page.getByText("No health checks yet")).toBeVisible();
    await expect(
      page.getByText(
        "Create your first check with the quick start: pick what to check and fill in only the essentials. Then fine-tune it in the editor, or pick a system and create and start it right away.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create your first check" }),
    ).toBeVisible();
  });

  test("runs tab renders its empty run table initially", async ({ page }) => {
    await page.goto("/health-checks/runs", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Health checks", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Runs" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Empty-state message from HealthCheckRunsTable's default. It now renders in
    // the DataTable's empty-state Card (not a table cell), so match by text.
    await expect(page.getByText("No health check runs found.")).toBeVisible();
  });
});

test.describe("Satellites (empty state)", () => {
  test("renders the page chrome with title, subtitle and create action", async ({
    page,
  }) => {
    await page.goto("/settings/satellites", {
      waitUntil: "load",
      timeout: 30_000,
    });

    // The settings shell titles the page from its descriptor (label and
    // description) as an <h2> heading.
    await expect(
      page.getByRole("heading", { name: "Satellites", level: 1, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Remote agents that run health checks from other networks.",
      ),
    ).toBeVisible();

    // The empty list shows ONE "Create satellite" button: the empty state's
    // call to action (the header action is hidden while the list is empty).
    await expect(
      page.getByRole("button", { name: "Create satellite", exact: true }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Create satellite", exact: true }),
    ).toBeVisible();

    // We must NOT be on the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Route not found");
  });

  test("shows the onboarding empty state when no satellites are registered", async ({
    page,
  }) => {
    await page.goto("/settings/satellites", {
      waitUntil: "load",
      timeout: 30_000,
    });

    await expect(page.getByText("No satellites yet")).toBeVisible();
    await expect(
      page.getByText(
        /A satellite is a small Checkstack agent you run somewhere else/,
      ),
    ).toBeVisible();

    // The numbered onboarding steps render as a list.
    await expect(
      page.getByText("Create a satellite here to mint a registration token."),
    ).toBeVisible();
    await expect(
      page.getByText(
        /Deploy the satellite container or binary on the target machine/,
      ),
    ).toBeVisible();
    await expect(
      page.getByText(/Once it's online, assign health checks to it/),
    ).toBeVisible();

    // The empty state offers the "Create satellite" CTA (inside the
    // "Registered satellites" region) since the admin has manage access, and it is the ONLY one on the
    // page: the header action is hidden while the list is empty.
    await expect(
      page
        .getByLabel("Registered satellites", { exact: true })
        .getByRole("button", { name: "Create satellite", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create satellite", exact: true }),
    ).toHaveCount(1);
  });
});

test.describe("Auth admin (empty state)", () => {
  test("applications tab starts empty and offers a create action", async ({
    page,
  }) => {
    await page.goto("/settings/access", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    const tab = page.getByRole("tab", { name: "Applications" });
    await expect(tab).toBeVisible();
    await tab.click();

    await expect(
      page.getByRole("heading", { name: "External applications" }),
    ).toBeVisible();
    // Brand-new DB: no external applications yet.
    await expect(
      page.getByText("No external applications configured yet."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create application" }),
    ).toBeVisible();
  });

  test("teams page starts empty with a create action", async ({ page }) => {
    await page.goto("/settings/access/teams", { timeout: NAV_TIMEOUT });

    // Teams is the first section of Settings > Teams and access; its tab is
    // selected and the section body shows the team manager.
    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Teams" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(
      page.getByRole("heading", { name: "Team management" }),
    ).toBeVisible();

    // Fresh DB: no teams exist yet.
    await expect(page.getByText("No teams found.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create team" }),
    ).toBeVisible();
  });
});

test.describe("Status pages (empty state)", () => {
  test("list renders its empty state when no pages exist", async ({ page }) => {
    await page.goto("/status-pages", { waitUntil: "domcontentloaded" });

    await expect(
      page.getByRole("heading", { name: "Status pages" }),
    ).toBeVisible({ timeout: 30_000 });
    // Empty state copy from StatusPagesListPage.
    await expect(page.getByText("No status pages yet")).toBeVisible();
    // We must not have landed on the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Route not found");
  });
});

test.describe("Maintenance windows (empty state)", () => {
  test("shows the empty state before any maintenance exists", async ({
    page,
  }) => {
    await page.goto("/maintenance", { waitUntil: "commit" });

    await expect(
      page.getByRole("heading", { name: "Maintenance", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    await expect(page.getByText("No planned maintenance")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Schedule maintenance" }),
    ).toBeVisible();
  });
});
