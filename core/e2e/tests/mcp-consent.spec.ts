import type { Page } from "@playwright/test";
import {
  test,
  expect,
} from "@checkstack/test-utils-frontend/playwright";

/**
 * MCP write level on the consent screen and the admin ceiling.
 *
 * The admin setting is the CEILING; the user picks the level for one connection
 * on the OAuth consent screen. These specs assert the two UI surfaces render
 * correctly (light theme, desktop viewport) and capture screenshots when
 * `SHOTS_DIR` is set.
 *
 * The admin is the onboarded first user (`auth.setup.ts`), so the settings page
 * renders for them and `getMcpConnectionInfo` (a plain user read) answers on the
 * consent page.
 */
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const WRITE_LEVEL_RADIOS = '[role="radiogroup"][aria-label="What may this connection change?"] input[type="radio"]';

/** Screenshot the current page into SHOTS_DIR when it is set (no-op in CI). */
async function shoot(page: Page, name: string): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

test.beforeEach(async ({ page }) => {
  // Force the light theme regardless of the runner's stored/derived choice.
  await page.addInitScript(() => {
    globalThis.localStorage?.setItem("checkstack-ui-theme", "light");
  });
});

test.describe("AI tools settings", () => {
  test("the old address opens AI tools with the limit", async ({ page }) => {
    await page.goto("/settings/sign-in/mcp", { waitUntil: "domcontentloaded" });

    await expect(page).toHaveURL(/\/settings\/ai-tools/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "AI tools", level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText("Most an AI tool may change", { exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    await shoot(page, "mcp-admin-ceiling");
  });
});

test.describe("MCP OAuth consent screen", () => {
  // A modern client requests every advertised scope, including the three write
  // level markers. The `sig` only has to be present for the page to render the
  // consent UI; the spec does not complete the flow.
  const signedQuery =
    "?client_id=e2e-mcp-client" +
    "&scope=" +
    encodeURIComponent(
      "openid checkstack:read checkstack:write:none checkstack:write:safe checkstack:write",
    ) +
    "&sig=e2e";

  test("offers the write levels up to the ceiling, defaulting to read-only", async ({
    page,
  }) => {
    await page.goto(`/auth/oauth-consent${signedQuery}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByRole("heading", { name: "Authorize access" }),
    ).toBeVisible({ timeout: 30_000 });

    // The default ceiling is `all`, so every level is offered.
    const radios = page.locator(WRITE_LEVEL_RADIOS);
    await expect(radios).toHaveCount(3, { timeout: 30_000 });
    await expect(
      page.locator(`${WRITE_LEVEL_RADIOS}[value="none"]`),
    ).toBeChecked();
    await expect(
      page.locator(`${WRITE_LEVEL_RADIOS}[value="non-destructive"]`),
    ).not.toBeChecked();
    await expect(
      page.locator(`${WRITE_LEVEL_RADIOS}[value="all"]`),
    ).not.toBeChecked();

    // The internal level markers are hidden from the scope badges.
    await expect(page.getByText("checkstack:write:none")).toHaveCount(0);

    await shoot(page, "mcp-consent-write-level");
  });
});
