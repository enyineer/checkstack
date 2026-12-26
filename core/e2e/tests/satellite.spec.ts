import { test, expect, findUuids } from "@checkstack/test-utils-frontend/playwright";
import { listOf, listRow } from "./support/lists";

/**
 * Satellites read/create UI (route `/settings/satellites`).
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * boot-once specs run in PARALLEL against that single shared DB. The DB is
 * therefore non-empty and shared, so this file is fully data-isolated: every
 * satellite it creates is namespaced with a unique-per-run suffix (`NS`) so
 * parallel specs never collide, and no test asserts on global table state (no
 * empty-state, no global counts). Tests within this file still run serially
 * (the chrome -> dialog -> create chain).
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SATELLITE_NAME = `e2e-satellite-${NS}`;
const SATELLITE_REGION = `eu-${NS}`;

/**
 * The list renders each satellite name inside the table (and, on mobile, a
 * card). The namespaced name is unique per run, so matching the name text
 * directly is enough to scope to our own entity without asserting global state.
 */
function satelliteName(
  page: import("@playwright/test").Page,
  name: string,
) {
  // Scope to the desktop table: the ResponsiveTable also renders a
  // display:none MobileCardList with the same name, which would otherwise trip
  // strict mode (two matches for the same namespaced satellite).
  return listOf(page).getByText(name, { exact: true });
}

test.describe("satellites", () => {
  test("renders the page chrome with title, subtitle and create action", async ({
    page,
  }) => {
    await page.goto("/settings/satellites", { waitUntil: "load", timeout: 30_000 });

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

    // Exactly ONE "New satellite" button: in the header when satellites
    // exist, in the empty state (header action hidden) when none do.
    await expect(
      page.getByRole("button", { name: "New satellite", exact: true }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "New satellite", exact: true }),
    ).toBeVisible();

    // We must NOT be on the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Page not found");
  });

  test("the create affordance opens the registration dialog", async ({
    page,
  }) => {
    await page.goto("/settings/satellites", { waitUntil: "load", timeout: 30_000 });

    const createButton = page.getByRole("button", {
      name: "New satellite",
      exact: true,
    });
    await expect(createButton).toHaveCount(1);
    await createButton.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "New satellite" }),
    ).toBeVisible();
    await expect(
      dialog.getByText(
        /A satellite runs health checks from another network\./,
      ),
    ).toBeVisible();

    // The registration form fields are present.
    await expect(dialog.getByLabel("Name")).toBeVisible();
    await expect(dialog.getByLabel("Region")).toBeVisible();
    await expect(
      dialog.getByPlaceholder("EU West Production"),
    ).toBeVisible();
    await expect(dialog.getByPlaceholder("eu-west-1")).toBeVisible();

    // Closing the dialog without creating anything dismisses the dialog. We
    // scope to the dialog only - the shared DB may already hold satellites
    // from other parallel specs, so we never assert a global empty state.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("creates a namespaced satellite and lists it", async ({ page }) => {
    await page.goto("/settings/satellites", { waitUntil: "load", timeout: 30_000 });

    const createButton = page.getByRole("button", {
      name: "New satellite",
      exact: true,
    });
    await expect(createButton).toHaveCount(1);
    await createButton.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Name").fill(SATELLITE_NAME);
    await dialog.getByLabel("Region").fill(SATELLITE_REGION);

    await dialog
      .getByRole("button", { name: "Create satellite", exact: true })
      .click();

    // On success the dialog switches to the credentials view (it does not
    // auto-close); the token that is shown once must be acknowledged.
    await expect(
      dialog.getByRole("heading", { name: "Copy your satellite token now" }),
    ).toBeVisible({ timeout: 30_000 });

    // The deploy command defaults to the standard image; picking "With browser"
    // switches both the seccomp extraction line and the run line to the
    // -browser image, and "Standard" switches back.
    const command = dialog.locator("pre");
    // Everything is filled in: the address of this instance and the token.
    const filledIn = (await command.textContent()) ?? "";
    expect(filledIn).toMatch(/CHECKSTACK_CORE_URL='https?:\/\/[^'<>]+'/);
    expect(filledIn).toMatch(/CHECKSTACK_SATELLITE_TOKEN='csat_[^']+'/);
    // A new satellite has no container to remove.
    await expect(command).not.toContainText("docker rm");
    // The image has the version of this server, never just "latest".
    const about = await page.request.get("/api/about");
    const { releaseVersion: version }: { releaseVersion: string } = await about.json();
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
    await expect(command).toContainText(`checkstack-satellite:${version}`);
    await expect(command).not.toContainText("checkstack-satellite-browser");
    await dialog.getByRole("radio", { name: "With browser" }).click();
    await expect(dialog.getByRole("radio", { name: "With browser" })).toHaveAttribute("aria-checked", "true");
    const browserWidth = (await dialog.boundingBox())!.width;
    if (process.env.SHOT_DIR) await dialog.screenshot({ path: `${process.env.SHOT_DIR}/sat-browser.png` });
    await expect(dialog.getByRole("radio", { name: "Standard" })).toHaveAttribute("aria-checked", "false");
    await expect(command).toContainText(`checkstack-satellite-browser:${version}`);
    await expect(command).not.toContainText("checkstack-satellite:");
    const browserCommand = await command.textContent();
    expect(browserCommand?.split(`checkstack-satellite-browser:${version}`)).toHaveLength(3);
    await dialog.getByRole("radio", { name: "Standard" }).click();
    await expect(command).not.toContainText("checkstack-satellite-browser");
    // The dialog keeps its width when the image (and so the command) changes.
    expect((await dialog.boundingBox())!.width).toBe(browserWidth);
    if (process.env.SHOT_DIR) await dialog.screenshot({ path: `${process.env.SHOT_DIR}/sat-standard.png` });

    await dialog.getByRole("button", { name: "I have saved it" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Our namespaced satellite now appears in the list. Scoped to our own
    // entity only - we never assert a global count on the shared DB.
    await expect(satelliteName(page, SATELLITE_NAME)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("replacing a token gives a full command with the new one", async ({ page }) => {
    await page.goto("/settings/satellites", { waitUntil: "load", timeout: 30_000 });
    const row = listRow({ page, text: SATELLITE_NAME });
    await row.getByRole("button", { name: `More actions for ${SATELLITE_NAME}` }).click();
    await page.getByRole("menuitem", { name: "Replace token" }).click();
    const question = page.getByRole("dialog", { name: `Replace the token of ${SATELLITE_NAME}?` });
    await question.getByRole("button", { name: "Replace token" }).click();

    const dialog = page.getByRole("dialog", { name: "Copy your satellite token now" });
    const command = dialog.locator("pre");
    await expect(command).toContainText("docker rm -fv checkstack-satellite");
    const filledIn = (await command.textContent()) ?? "";
    expect(filledIn).toMatch(/CHECKSTACK_CORE_URL='https?:\/\/[^'<>]+'/);
    const token = /CHECKSTACK_SATELLITE_TOKEN='(csat_[^']+)'/.exec(filledIn)?.[1];
    expect(token).toBeTruthy();
    await expect(dialog.getByText(token!, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "I have saved it" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a satellite row shows its name and region, never its id, and the region stays on one line", async ({
    page,
  }) => {
    await page.goto("/settings/satellites", { waitUntil: "load", timeout: 30_000 });
    const name = satelliteName(page, SATELLITE_NAME);
    await expect(name).toBeVisible({ timeout: 30_000 });
    const row = listRow({ page, text: SATELLITE_NAME });
    // The generic id-leak scan exempts <IdText>, so check the row's text
    // directly: a UUID here is the id shown as a subtitle under the name.
    expect(findUuids({ text: (await row.textContent()) ?? "" })).toEqual([]);
    await expect(row.locator("[data-id-display]")).toHaveCount(0);
    // The region is one line: its cell is no taller than a one-line cell.
    const region = row.getByText(SATELLITE_REGION, { exact: true });
    const box = (await region.boundingBox())!;
    expect(box.height).toBeLessThan(24);
  });
});
