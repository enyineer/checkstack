import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Browser verification for the embed and Backstage settings pages (phase P1a),
 * with screenshots.
 *
 * Two surfaces against the real boot-once backend:
 *  1. Settings > Organization > Embeds (`/settings/embeds`): the three host
 *     surfaces and the widgets each contributes. The default widgets come from
 *     the owning domain plugins (health checks, problems, incidents, ...).
 *  2. Settings > Organization > Backstage links (`/settings/backstage-links`):
 *     the link review. A component-to-system link is seeded straight into the
 *     plugin table (a real annotation link is reported by the Backstage service
 *     caller, which no browser session is), then the claim, suggestion and
 *     ignored tabs are asserted, and a claim is rejected then restored.
 *
 * Data is namespaced per run so the shared, parallel boot-once database never
 * collides.
 */

// Screenshots are captured light-theme at 1440x900.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const PAYMENTS_SYSTEM = `Payments ${NS}`;
const SEARCH_SYSTEM = `Search ${NS}`;
const CLAIM_REF = `component:default/payments-${NS}`;
const SUGGEST_REF = `component:default/search-${NS}`;
const IGNORED_REF = `component:default/legacy-${NS}`;

const NAV = 30_000;

/** The harness's e2e database URL: `DATABASE_URL` from the env or the repo `.env`. */
function e2eDatabaseUrl(): string {
  const base = process.env.DATABASE_URL ?? readEnvDatabaseUrl();
  if (!base) {
    throw new Error(
      "No DATABASE_URL: run the e2e harness or keep DATABASE_URL in the repo .env.",
    );
  }
  const url = new URL(base);
  url.pathname = `/${process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e"}`;
  return url.toString();
}

function readEnvDatabaseUrl(): string | undefined {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, ".env");
    if (existsSync(candidate)) {
      const text = readFileSync(candidate, "utf8");
      for (const raw of text.split("\n")) {
        const line = raw.trim();
        const withoutExport = line.startsWith("export ")
          ? line.slice(7).trim()
          : line;
        if (!withoutExport.startsWith("DATABASE_URL=")) continue;
        return withoutExport
          .slice("DATABASE_URL=".length)
          .trim()
          .replaceAll(/^["']|["']$/g, "");
      }
      return undefined;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Call an oRPC procedure and unwrap its `{ json }` envelope. */
async function orpc<T = Record<string, unknown>>({
  page,
  plugin,
  proc,
  input,
}: {
  page: Page;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await page.request.post(`/api/${plugin}/${proc}`, {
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
}: {
  page: Page;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Create a catalog system as the admin session and return its id. */
async function createSystem({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<string> {
  const system = await orpc<{ id: string }>({
    page,
    plugin: "catalog",
    proc: "createSystem",
    input: { name },
  });
  return system.id;
}

/** Seed the component-to-system links straight into the plugin table. */
async function seedLinks({
  systemId,
}: {
  systemId: string;
}): Promise<void> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO plugin_backstage.backstage_entity_links
         (entity_ref, system_id, location, provenance, ignored, ignored_by, ignored_at, reported_at)
       VALUES
         ($1, $2, 'url:https://github.com/acme/payments/catalog-info.yaml', 'annotation', false, NULL, NULL, now()),
         ($3, $2, 'url:https://github.com/acme/search/catalog-info.yaml', 'annotation', false, NULL, NULL, now()),
         ($4, $2, 'url:https://github.com/acme/legacy/catalog-info.yaml', 'annotation', true, 'e2e', now(), now())
       ON CONFLICT (entity_ref, system_id) DO NOTHING`,
      [CLAIM_REF, systemId, SUGGEST_REF, IGNORED_REF],
    );
  } finally {
    await client.end();
  }
}

test.describe("embed and backstage settings", () => {
  test("the Embeds page shows every host surface and its widgets", async ({
    page,
  }) => {
    await page.goto("/settings/embeds", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Embeds", level: 1 }),
    ).toBeVisible({ timeout: NAV });

    // The three surfaces render as form groups with a "Show widgets" switch,
    // and each carries a multi-select of the widgets to hide.
    const body = page.getByRole("main");
    await expect(body.getByRole("region", { name: "Surfaces" })).toBeVisible({
      timeout: NAV,
    });
    for (const surface of ["Entity section", "Entity card", "Home"]) {
      await expect(body.getByText(surface, { exact: true })).toBeVisible();
    }
    await expect(body.getByRole("switch", { name: "Show widgets" })).toHaveCount(3);
    await expect(
      body.getByRole("combobox", { name: "Widgets to hide" }),
    ).toHaveCount(3);

    await shot({ page, name: "bs-embeds-settings" });
  });

  test("the Backstage links page reviews claims, suggestions and ignored links", async ({
    page,
  }) => {
    const systemId = await createSystem({ page, name: PAYMENTS_SYSTEM });
    await createSystem({ page, name: SEARCH_SYSTEM });
    await seedLinks({ systemId });

    await page.goto("/settings/backstage-links", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Backstage links", level: 1 }),
    ).toBeVisible({ timeout: NAV });

    // Claims: the annotation links the manager sees, scoped to their systems.
    // Both seeded links point at the same system, so scope to the row.
    const claimRow = page.getByRole("row", { name: new RegExp(CLAIM_REF) });
    await expect(claimRow).toBeVisible({ timeout: NAV });
    await expect(
      claimRow.getByText(PAYMENTS_SYSTEM, { exact: true }),
    ).toBeVisible();
    await expect(
      claimRow.getByText("catalog-info.yaml in acme/payments", { exact: true }),
    ).toBeVisible();
    await shot({ page, name: "bs-backstage-claims" });
    // The same surface in dark theme.
    await page.emulateMedia({ colorScheme: "dark" });
    await shot({ page, name: "bs-backstage-claims-dark" });
    await page.emulateMedia({ colorScheme: "light" });

    // Suggestions: a readable system whose name matches an unlinked entity.
    await page.getByRole("button", { name: "Suggested", exact: true }).click();
    const suggestionRow = page.getByRole("row", { name: new RegExp(SUGGEST_REF) });
    await expect(suggestionRow).toBeVisible({ timeout: NAV });
    await expect(
      suggestionRow.getByText(SEARCH_SYSTEM, { exact: true }),
    ).toBeVisible();

    // Rejected: the persisted, audited deny list.
    await page.getByRole("button", { name: "Rejected", exact: true }).click();
    const ignoredRow = page.getByRole("row", { name: new RegExp(IGNORED_REF) });
    await expect(ignoredRow).toBeVisible({ timeout: NAV });
    await expect(ignoredRow.getByText("e2e", { exact: true })).toBeVisible();
    await shot({ page, name: "bs-backstage-rejected" });
    await page.emulateMedia({ colorScheme: "dark" });
    await shot({ page, name: "bs-backstage-rejected-dark" });
    await page.emulateMedia({ colorScheme: "light" });
  });

  test("rejecting a claim moves it to the ignored list, and restoring returns it", async ({
    page,
  }) => {
    const systemId = await createSystem({ page, name: `Reject ${NS}` });
    const claimRef = `component:default/reject-${NS}`;
    const client = new Client({ connectionString: e2eDatabaseUrl() });
    await client.connect();
    try {
      await client.query(
        `INSERT INTO plugin_backstage.backstage_entity_links
           (entity_ref, system_id, location, provenance, ignored, reported_at)
         VALUES ($1, $2, 'url:https://github.com/acme/reject/catalog-info.yaml', 'annotation', false, now())`,
        [claimRef, systemId],
      );
    } finally {
      await client.end();
    }

    await page.goto("/settings/backstage-links", { timeout: NAV });
    const row = page.getByRole("row", { name: new RegExp(claimRef) });
    await expect(row).toBeVisible({ timeout: NAV });
    await row.getByRole("button", { name: "Reject link", exact: true }).click();

    // Gone from claims.
    await expect(page.getByText(claimRef, { exact: true })).toHaveCount(0, {
      timeout: NAV,
    });

    // Present on the rejected tab, with the audit line, and restorable.
    await page.getByRole("button", { name: "Rejected", exact: true }).click();
    const ignoredRow = page.getByRole("row", { name: new RegExp(claimRef) });
    await expect(ignoredRow).toBeVisible({ timeout: NAV });
    await ignoredRow.getByRole("button", { name: "Restore", exact: true }).click();

    await page.getByRole("button", { name: "Claimed by annotation", exact: true }).click();
    await expect(
      page.getByRole("row", { name: new RegExp(claimRef) }),
    ).toBeVisible({ timeout: NAV });
  });
});
