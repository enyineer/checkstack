/**
 * One pass through the upgraded app in a real browser, as the admin of the old
 * release: the pages people open first, a bookmark from before the upgrade, and
 * the notice that says what changed.
 */
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { ADMIN, type Seeded } from "./seed-0.149";
import type { CandidateSeeded } from "./seed-candidate";
import type { Checks } from "./verify";

export async function browserPass({
  checks,
  baseUrl,
  seeded,
  shotsDir,
}: {
  checks: Checks;
  baseUrl: string;
  seeded: Seeded;
  shotsDir?: string;
}): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name: string): Promise<void> => {
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `browser-${name}.png`) });
    };

    await checks.check("browser: the admin signs in with the old password", async () => {
      await page.goto(`${baseUrl}/auth/login`);
      await page.getByLabel(/email/i).first().fill(ADMIN.email);
      await page.getByLabel(/password/i).first().fill(ADMIN.password);
      await page.getByRole("button", { name: /^sign in$/i }).click();
      await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
      await expect(page.getByRole("button", { name: ADMIN.name })).toBeVisible({ timeout: 20_000 });
    });
    await checks.check("browser: the usage reporting question can be answered", async () => {
      // New in 1.0 and asked once; it covers the page until it is answered.
      const decline = page.getByRole("button", { name: "Don't share" });
      await decline.click({ timeout: 20_000 });
      await expect(decline).toBeHidden();
    });
    await checks.check("browser: the notice says what changed and can be dismissed", async () => {
      const notice = page.getByRole("status").filter({ hasText: "Checkstack was upgraded" });
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await shot("home");
      await notice.getByRole("link", { name: "See what changed" }).click();
      await page.waitForURL(/\/settings\/about\/updates/);
      await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible();
      await expect(
        page.getByText("Visitors who are not signed in see nothing by default"),
      ).toBeVisible();
      await shot("what-changed");
      await page.getByRole("button", { name: "Dismiss the upgrade notice" }).click();
      await expect(notice).toBeHidden();
      await page.reload();
      await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible();
      await expect(notice).toBeHidden();
    });
    await checks.check("browser: a bookmark from before the upgrade opens the same thing", async () => {
      await page.goto(`${baseUrl}/catalog/system/${seeded.ids.checkout}`);
      await page.waitForURL(new RegExp(`/systems/${seeded.ids.checkout}`));
      await expect(page.getByRole("heading", { name: "Checkout API" }).first()).toBeVisible({ timeout: 20_000 });
      await shot("system");
      await page.goto(`${baseUrl}/incident/${seeded.ids.incident}`);
      await expect(page.getByText("Checkout errors").first()).toBeVisible({ timeout: 20_000 });
    });
    await checks.check("browser: an old health check opens in the editor", async () => {
      await page.goto(`${baseUrl}/health-checks`);
      await expect(page.getByText("Checkout HTTP").first()).toBeVisible({ timeout: 20_000 });
      await shot("health-checks");
    });
    await checks.check("browser: a visitor sees the published status page", async () => {
      const visitor = await browser.newContext();
      const status = await visitor.newPage();
      await status.goto(`${baseUrl}/statuspage/view/acme`);
      await expect(status.getByText("Acme status").first()).toBeVisible({ timeout: 20_000 });
      await expect(status.getByText("Checkout errors").first()).toBeVisible();
      if (shotsDir) await status.screenshot({ path: path.join(shotsDir, "browser-status-page.png"), fullPage: true });
      await visitor.close();
    });
    await checks.check("browser: no page threw an error", async () => {
      expect(errors).toEqual([]);
    });
  } finally {
    await browser.close();
  }
}

/** The pages of the features the release candidates introduced, with what was made there. */
export async function candidatePass({
  checks,
  baseUrl,
  seeded,
  shotsDir,
}: {
  checks: Checks;
  baseUrl: string;
  seeded: CandidateSeeded;
  shotsDir?: string;
}): Promise<void> {
  const { ids } = seeded;
  const pages: { name: string; route: string; shows: string; values?: RegExp }[] = [
    { name: "dashboard", route: `/dashboards/${ids.board}`, shows: "Ledger board", values: /^\d+(\.\d+)?\s*%$/ },
    { name: "problem", route: `/problems/${ids.closedProblem}`, shows: "Ledger HTTP failing on Ledger" },
    { name: "page", route: `/oncall/pages/${ids.resolvedPage}`, shows: "Ledger HTTP failing on Ledger" },
    { name: "schedule", route: `/oncall/schedules/${ids.schedule}`, shows: "Ledger rotation" },
    { name: "policy", route: `/oncall/policies/${ids.policy}`, shows: "Ledger escalation" },
    { name: "call-flow", route: `/settings/voice/builder/${ids.callFlow}`, shows: "Checkstack calls about" },
    { name: "system", route: `/systems/${ids.ledger}`, shows: "Order flow" },
  ];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await context.addCookies(
      (seeded.adminHeaders.cookie ?? "").split("; ").map((cookie) => {
        const [name = "", ...value] = cookie.split("=");
        return { name, value: value.join("="), url: baseUrl };
      }),
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const { name, route, shows, values } of pages) {
      await checks.check(`browser: ${route.replace(/[0-9a-f-]{36}/, "...")} shows what the candidate stored`, async () => {
        await page.goto(`${baseUrl}${route}`);
        try {
          await expect(page.getByText(shows).first()).toBeVisible({ timeout: 20_000 });
          // A percentage: the panels finished loading and have values.
          if (values) await expect(page.getByText(values).first()).toBeVisible({ timeout: 20_000 });
          await expect(page.getByText(/Something went wrong|not installed|^No data$/)).toHaveCount(0, { timeout: 20_000 });
        } finally {
          if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `candidate-${name}.png`) });
        }
      });
    }
    await checks.check("browser: none of these pages threw an error", async () => {
      expect(errors).toEqual([]);
    });
  } finally {
    await browser.close();
  }
}
