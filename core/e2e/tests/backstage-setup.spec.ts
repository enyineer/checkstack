import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { setDarkAndSettle, setLight } from "./support/theme";
import { ADMIN_USER } from "./support/auth";

/**
 * Browser verification for the Backstage setup page: the import preview, the
 * team sync and the identity matching, each a preview the admin applies.
 *
 * The backend reads the catalog over HTTP, so the test serves a tiny catalog on
 * a loopback port and points a real `backstage` GitOps provider at it (created
 * as the admin session over oRPC). The provider target carries a per-run path
 * segment, so the picker item is unique in the shared database.
 */

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;

const PROVIDER_NAME = `Backstage smoke ${NS}`;

const CATALOG: {
  items: Array<{
    apiVersion: string;
    kind: string;
    metadata: {
      name: string;
      namespace: string;
      title?: string;
      annotations?: Record<string, string>;
    };
    spec?: { members: string[] };
  }>;
} = {
  items: [
    {
      apiVersion: "backstage.io/v1alpha1",
      kind: "Component",
      metadata: {
        name: "payments-api",
        namespace: "default",
        title: "Payments API",
        annotations: { "checkstack.dev/import": "true" },
      },
    },
    {
      apiVersion: "backstage.io/v1alpha1",
      kind: "Component",
      metadata: {
        name: "search-indexer",
        namespace: "default",
        annotations: { "checkstack.dev/import": "true" },
      },
    },
    {
      apiVersion: "backstage.io/v1alpha1",
      kind: "Group",
      metadata: { name: "payments", namespace: "default", title: "Payments" },
      spec: { members: ["jane"] },
    },
    {
      apiVersion: "backstage.io/v1alpha1",
      kind: "User",
      metadata: {
        name: "jane",
        namespace: "default",
        annotations: { "backstage.io/ldap-dn": "uid=jane,ou=people,dc=acme" },
      },
    },
  ],
};

let catalogServer: Server;
/** The stub catalog's port, bound at `beforeAll` (ephemeral, so parallel runs never collide). */
let catalogPort = 0;
function target(): string {
  return `http://127.0.0.1:${catalogPort}/${NS}`;
}

test.beforeAll(async () => {
  catalogServer = createServer((req, res) => {
    if (req.url?.includes("/api/catalog/entities")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(CATALOG));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) =>
    catalogServer.listen(0, "127.0.0.1", resolve),
  );
  const address = catalogServer.address();
  if (address === null || typeof address === "string") {
    throw new Error("stub catalog did not bind a TCP port");
  }
  catalogPort = address.port;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => catalogServer.close(() => resolve()));
});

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
  expect(res.ok(), `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/**
 * Screenshot the viewport with one settings section scrolled into view. The
 * settings shell scrolls its own main area, so a full-page screenshot only
 * captures the top of the page; scrolling the section up first shows the whole
 * changed section (method cards, pickers, count chips) at 1440x900.
 */
async function shotSection({
  page,
  name,
  section,
}: {
  page: Page;
  name: string;
  section: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.getByRole("main").getByRole("region", { name: section }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Parse an `rgb(...)`/`rgba(...)` computed color into its channels. */
function parseRgb(value: string): [number, number, number] {
  const match = value.match(/\d+(\.\d+)?/g) ?? [];
  return [Number(match[0] ?? 0), Number(match[1] ?? 0), Number(match[2] ?? 0)];
}

/** One sRGB channel's linear luminance contribution (WCAG). */
function channelLuminance(value: number): number {
  const v = value / 255;
  return v <= 0.039_28 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of an sRGB color (WCAG). */
function relativeLuminance([r, g, b]: [number, number, number]): number {
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

/** The WCAG contrast ratio between two sRGB colors. */
function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** What is wider than the screen, by name, so a failure says what to fix. */
async function widerThanScreen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) throw new Error("no main");
    const limit = document.documentElement.clientWidth;
    const scrolls = [document.documentElement, main].filter(
      (el) => el.scrollWidth > el.clientWidth + 1,
    );
    if (scrolls.length === 0) return [];
    const wide = [...main.querySelectorAll("*")]
      .filter((el) => el.getBoundingClientRect().right > limit + 1)
      .map((el) => `${el.tagName} ${(el.textContent ?? "").trim().slice(0, 60)}`);
    return ["the page scrolls sideways", ...wide];
  });
}

/** The WCAG contrast ratio between a table text and its painted background. */
async function contrastRatioOfCell({
  page,
  text,
}: {
  page: Page;
  text: string;
}): Promise<number> {
  const pair = await page.evaluate((wanted: string) => {
    // The element that draws the text (a badge, a link), not the cell around it.
    const cell = [...document.querySelectorAll("td, td *")].findLast(
      (c) => c.textContent?.trim() === wanted,
    );
    if (!cell) throw new Error(`No table cell contains "${wanted}"`);
    let background = "rgb(255, 255, 255)";
    for (let el: Element | null = cell; el; el = el.parentElement) {
      const bg = getComputedStyle(el).backgroundColor;
      if (!bg.includes("rgba(0, 0, 0, 0)") && bg !== "transparent") {
        background = bg;
        break;
      }
    }
    return { text: getComputedStyle(cell).color, background };
  }, text);
  return contrastRatio(parseRgb(pair.text), parseRgb(pair.background));
}

async function chooseProvider(page: Page): Promise<void> {
  await page.getByRole("combobox", { name: "Backstage provider" }).first().click();
  await page
    .getByRole("option")
    .filter({ hasText: PROVIDER_NAME })
    .first()
    .click();
}

/** The harness's e2e database URL: `DATABASE_URL` from the env or the repo `.env`. */
function e2eDatabaseUrl(): string {
  const base = process.env.DATABASE_URL ?? readEnvDatabaseUrl();
  if (!base) {
    throw new Error("No DATABASE_URL: run the e2e harness or keep DATABASE_URL in the repo .env.");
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
        const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
        if (!withoutExport.startsWith("DATABASE_URL=")) continue;
        return withoutExport.slice("DATABASE_URL=".length).trim().replaceAll(/^["']|["']$/g, "");
      }
      return undefined;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/**
 * The admin's Checkstack sign-in account id for the `credential` provider. The
 * identity mapping matches a Backstage user's directory key to this account id;
 * reading it here lets the regression prove the Checkstack side is really
 * consulted (B1) without seeding anything.
 */
async function credentialAccountId(): Promise<string> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    const res = await client.query<{ account_id: string }>(
      `SELECT a.account_id FROM plugin_auth."account" a
         JOIN plugin_auth."user" u ON u.id = a.user_id
        WHERE u.email = $1 AND a.provider_id = 'credential'
        LIMIT 1`,
      [ADMIN_USER.email],
    );
    const accountId = res.rows[0]?.account_id;
    if (accountId === undefined) {
      throw new Error("No credential account for the admin user.");
    }
    return accountId;
  } finally {
    await client.end();
  }
}

test.describe("backstage setup", () => {
  test("previews the import, syncs teams and previews the identity mapping", async ({
    page,
  }) => {
    const created = await orpc<{ id: string }>({
      page,
      plugin: "gitops",
      proc: "createProvider",
      input: {
        type: "backstage.import",
        config: {
          target: target(),
          displayName: PROVIDER_NAME,
          pathPattern: "catalog",
          syncInterval: 300,
          deletionPolicy: "orphan",
          namespaces: ["default"],
          kinds: ["component", "group", "user"],
          createTeamPerOwnerGroup: true,
        },
      },
    });

    // Creating the provider syncs it at once. Wait for that, then change the
    // catalog: the preview must show exactly these two changes.
    const imported = async (): Promise<string[]> => {
      const { systems } = await orpc<{ systems: Array<{ name: string }> }>({
        page,
        plugin: "catalog",
        proc: "listSystems",
        input: {},
      });
      return systems.map((system) => system.name);
    };
    await expect.poll(imported, { timeout: 60_000 }).toContain("Payments API");
    await expect.poll(imported, { timeout: 60_000 }).toContain("search-indexer");
    CATALOG.items[1]!.metadata.title = "Search indexer";
    CATALOG.items.push({
      apiVersion: "backstage.io/v1alpha1",
      kind: "Component",
      metadata: {
        name: "ledger-api",
        namespace: "default",
        title: "Ledger API",
        annotations: { "checkstack.dev/import": "true" },
      },
    });

    await page.goto("/settings/backstage/setup", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Backstage", level: 1 }),
    ).toBeVisible({ timeout: NAV });

    const main = page.getByRole("main");
    // Other specs may have added providers: nothing is chosen for the admin then.
    await chooseProvider(page);
    for (const section of ["Import preview", "Team sync", "Identity matching"]) {
      await expect(main.getByRole("region", { name: section })).toBeVisible({
        timeout: NAV,
      });
    }

    // The picker shows the provider's NAME, with the URL as secondary text.
    await expect(
      page.getByRole("combobox", { name: "Backstage provider" }).first(),
    ).toContainText(PROVIDER_NAME);

    // Import preview: only what really changes, by DISPLAY name; the generated
    // folded key is plumbing and is never shown.
    const preview = main.getByRole("region", { name: "Import preview" });
    await expect(preview.getByRole("row", { name: /New.*Ledger API/ })).toBeVisible({
      timeout: NAV,
    });
    await expect(preview.getByRole("row", { name: /Changed.*Search indexer/ })).toBeVisible();
    await expect(preview.getByRole("link", { name: "ledger-api" })).toBeVisible();
    await expect(preview.getByText("Payments API", { exact: true })).toHaveCount(0);
    await expect(preview.getByText(/1 unchanged/)).toBeVisible();
    await expect(main.getByText(/backstage-backstage-default-component-payments-api/)).toHaveCount(0);
    await shot({ page, name: "bs-setup-import" });

    await setDarkAndSettle(page);
    // The entity and system cells must be readable in dark (regression guard for
    // the light-mode-text-on-dark bug the screenshot used to show).
    for (const text of ["New", "ledger-api", "Ledger API"]) {
      await expect
        .poll(() => contrastRatioOfCell({ page, text }), { message: `contrast for "${text}" in dark` })
        .toBeGreaterThanOrEqual(4.5);
    }
    await shot({ page, name: "bs-setup-import-dark" });
    await setLight(page);

    // Team sync: the preview names the group's team, then applying it runs inline.
    await main.getByRole("button", { name: "Preview team sync", exact: true }).click();
    const teams = main.getByRole("region", { name: "Team sync" });
    await expect(teams.getByText("Backstage group payments", { exact: true })).toBeVisible({
      timeout: NAV,
    });
    // The person who cannot be added is named, not left as a bare count.
    await expect(teams.getByRole("heading", { name: "People without an account" })).toBeVisible();
    await expect(teams.getByText(/jane/)).toBeVisible();
    await expect(main.getByText(/orphan|vouched|dry run|\(s\)/i)).toHaveCount(0);
    await shotSection({ page, name: "bs-setup-team-sync", section: "Team sync" });
    await setDarkAndSettle(page);
    await shotSection({ page, name: "bs-setup-team-sync-dark", section: "Team sync" });
    await setLight(page);
    await teams.getByRole("button", { name: "Apply team sync", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Apply team sync", exact: true })
      .click();
    await expect(teams.getByText("Team sync applied", { exact: false })).toBeVisible({
      timeout: NAV,
    });
    // The result replaces the plan: what was applied cannot be applied twice.
    await expect(teams.getByText("Backstage group payments", { exact: true })).toHaveCount(0);
    await expect(teams.getByRole("button", { name: "Apply team sync", exact: true })).toBeDisabled();

    // The apply wrote an admin audit entry with the acting user (item 8).
    const audit = await orpc<{ events: Array<{ action: string; actorId: string }> }>({
      page,
      plugin: "auth",
      proc: "getIdentityAuditLog",
      input: { limit: 50 },
    });
    const applied = audit.events.find((event) => event.action === "team-sync-applied");
    expect(applied, "a team-sync-applied audit entry").toBeDefined();
    expect(applied?.actorId).toBeTruthy();

    // Identity matching: the preview shows the counts, and a zero count chip is
    // NOT toned as a warning.
    const identity = main.getByRole("region", { name: "Identity matching" });
    await identity.getByRole("radio", { name: /Directory key/ }).click();
    await identity.getByRole("button", { name: "Preview matches", exact: true }).click();
    await expect(identity.getByText("0 matched", { exact: true })).toBeVisible({ timeout: NAV });
    await expect(identity.getByText("1 without an account", { exact: true })).toBeVisible();
    const sharedChip = identity.getByText("0 values shared by several people", { exact: true });
    await expect(sharedChip).toBeVisible();
    await expect(sharedChip).not.toHaveClass(/status-down|status-degraded/);
    await shotSection({ page, name: "bs-setup-identity", section: "Identity matching" });
    await setDarkAndSettle(page);
    await shotSection({ page, name: "bs-setup-identity-dark", section: "Identity matching" });
    await setLight(page);

    // Same SSO: the method card switches the key to the provider subject, and
    // the matches of the other method are gone.
    await identity.getByRole("radio", { name: /Same SSO/ }).click();
    await expect(identity.getByText("0 matched", { exact: true })).toHaveCount(0);
    await identity.getByRole("button", { name: "Preview matches", exact: true }).click();
    await expect(identity.getByText("0 matched", { exact: true })).toBeVisible({ timeout: NAV });

    // Every width: nothing is wider than the screen, with all results open
    // (DEF-5: the page was 413 px wide on a 390 px phone).
    await teams.getByRole("button", { name: "Preview team sync", exact: true }).click();
    await expect(teams.getByText("Backstage group payments", { exact: true }).first()).toBeAttached({
      timeout: NAV,
    });
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(400);
      expect(await widerThanScreen(page), `setup at ${width} px`).toEqual([]);
      for (const section of ["Import preview", "Team sync", "Identity matching"]) {
        await shotSection({
          page,
          name: `bs-setup-${section.toLowerCase().replace(" ", "-")}-${width}`,
          section,
        });
      }
    }
    await page.goto("/settings/backstage/links", { timeout: NAV });
    await expect(page.getByRole("heading", { name: "Backstage", level: 1 })).toBeVisible({
      timeout: NAV,
    });
    await expect(main.getByText(/No links yet|Linked/).first()).toBeVisible({ timeout: NAV });
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(400);
      expect(await widerThanScreen(page), `links at ${width} px`).toEqual([]);
      await shot({ page, name: `bs-links-${width}` });
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Regression (B1): the Checkstack side of the mapping is really consulted.
    // Before the fix the `backstage` service was refused by `listUserIdentityFacts`
    // and the refusal was swallowed as "no accounts", so a real account could
    // never match. Point the catalog user's directory key at the admin's REAL
    // Checkstack credential account and expect one match.
    const accountId = await credentialAccountId();
    CATALOG.items[3]!.metadata.annotations!["backstage.io/ldap-dn"] = accountId;
    const direct = await orpc<{ counts: { matched: number; noAccount: number } }>({
      page,
      plugin: "backstage",
      proc: "previewIdentityMapping",
      input: {
        providerId: created.id,
        method: "directory",
        backstageKey: "backstage.io/ldap-dn",
        checkstackProvider: "credential",
      },
    });
    expect(direct.counts.matched).toBe(1);
    expect(direct.counts.noAccount).toBe(0);

    // A real sync names the created systems by their DISPLAY name (the entity
    // title), never the folded provenance key.
    await orpc({ page, plugin: "gitops", proc: "triggerSync", input: { providerId: created.id } });
    await expect.poll(imported, { timeout: 60_000 }).toContain("Ledger API");
    const names = await imported();
    expect(names.some((name) => name.startsWith("backstage-backstage-"))).toBe(false);

    // GitOps: the provider is listed by its name with one create button, and
    // what it created is a list that fits a phone.
    for (const [tab, wanted] of [
      ["providers", PROVIDER_NAME],
      ["status", "Payments API"],
    ] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/settings/gitops/${tab}`, { timeout: NAV });
      await expect(main.getByText(wanted).first()).toBeVisible({ timeout: NAV });
      if (tab === "providers") {
        await expect(page.getByRole("button", { name: "New provider" })).toHaveCount(1);
        await expect(main.getByText("Every 5 minutes").first()).toBeVisible();
      }
      await shot({ page, name: `gitops-${tab}` });
      await setDarkAndSettle(page);
      await shot({ page, name: `gitops-${tab}-dark` });
      await setLight(page);
      for (const width of [768, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(400);
        expect(await widerThanScreen(page), `gitops ${tab} at ${width} px`).toEqual([]);
        await shot({ page, name: `gitops-${tab}-${width}` });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Regression (M2): a catalog sync never changes teams on its own (no
    // audit entry appears); the explicit Apply is the only writer and is
    // audited with the acting admin, so membership never changes without a trail.
    const hasAudit = async ({ actorId }: { actorId?: string }): Promise<boolean> => {
      const log = await orpc<{ events: Array<{ action: string; actorId: string }> }>({
        page,
        plugin: "auth",
        proc: "getIdentityAuditLog",
        input: { limit: 50 },
      });
      return log.events.some(
        (event) =>
          event.action === "team-sync-applied" &&
          (actorId === undefined || event.actorId === actorId),
      );
    };
    // The earlier Apply (and this catalog sync) were audited with the admin,
    // never with the backstage service (the retired automatic sync's actor).
    expect(await hasAudit({ actorId: "service:backstage" })).toBe(false);
    // What is applied is a preview somebody saw: an unknown one is refused.
    const refused = await page.request.post("/api/backstage/applyTeamSync", {
      data: { json: { providerId: created.id, previewId: "0".repeat(64) } },
    });
    expect(refused.ok()).toBe(false);
    const { previewId } = await orpc<{ previewId: string }>({
      page,
      plugin: "backstage",
      proc: "previewTeamSync",
      input: { providerId: created.id },
    });
    await orpc({
      page,
      plugin: "backstage",
      proc: "applyTeamSync",
      input: { providerId: created.id, previewId },
    });
    await expect.poll(() => hasAudit({}), { timeout: 30_000 }).toBe(true);
  });
});
