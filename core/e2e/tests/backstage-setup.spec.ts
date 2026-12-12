import { createServer, type Server } from "node:http";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Browser verification for the Backstage setup page: the import preview, the
 * team sync and the identity matching, each a dry run the admin applies.
 *
 * The backend reads the catalog over HTTP, so the test serves a tiny catalog on
 * a loopback port and points a real `backstage` GitOps provider at it (created
 * as the admin session over oRPC). The provider target carries a per-run path
 * segment, so the picker item is unique in the shared database.
 */

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
const CATALOG_PORT = 18_712;
const TARGET = `http://127.0.0.1:${CATALOG_PORT}/${NS}`;
const PROVIDER_NAME = `Backstage smoke ${NS}`;

const CATALOG = {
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
    catalogServer.listen(CATALOG_PORT, "127.0.0.1", resolve),
  );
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
 * changed section (method cards, pickers, dry-run chips) at 1440x900.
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

/**
 * Switch the page to dark and WAIT for the theme to settle. The app applies the
 * dark class in an effect and the table rows animate `color`, so a screenshot
 * (or a contrast check) taken immediately can catch a half-applied theme with
 * light-mode text on a dark background. Waiting for `html.dark` plus the
 * transition makes both deterministic.
 */
async function setDarkAndSettle(page: Page): Promise<void> {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
  await page.waitForTimeout(300);
}

async function setLight(page: Page): Promise<void> {
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.classList.contains("light"));
  await page.waitForTimeout(300);
}

/** Parse an `rgb(...)`/`rgba(...)` computed colour into its channels. */
function parseRgb(value: string): [number, number, number] {
  const match = value.match(/\d+(\.\d+)?/g) ?? [];
  return [Number(match[0] ?? 0), Number(match[1] ?? 0), Number(match[2] ?? 0)];
}

/** One sRGB channel's linear luminance contribution (WCAG). */
function channelLuminance(value: number): number {
  const v = value / 255;
  return v <= 0.039_28 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of an sRGB colour (WCAG). */
function relativeLuminance([r, g, b]: [number, number, number]): number {
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

/** The WCAG contrast ratio between two sRGB colours. */
function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** The WCAG contrast ratio between a table cell's text and its painted background. */
async function contrastRatioOfCell({
  page,
  text,
}: {
  page: Page;
  text: string;
}): Promise<number> {
  const pair = await page.evaluate((wanted: string) => {
    const cell = [...document.querySelectorAll("td")].find((c) =>
      c.textContent?.includes(wanted),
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

test.describe("backstage setup", () => {
  test("previews the import, syncs teams and dry-runs the identity mapping", async ({
    page,
  }) => {
    const created = await orpc<{ id: string }>({
      page,
      plugin: "gitops",
      proc: "createProvider",
      input: {
        type: "backstage",
        config: {
          target: TARGET,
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

    await page.goto("/settings/backstage-setup", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Backstage setup", level: 1 }),
    ).toBeVisible({ timeout: NAV });

    const main = page.getByRole("main");
    for (const section of ["Import preview", "Team sync", "Identity matching"]) {
      await expect(main.getByRole("region", { name: section })).toBeVisible({
        timeout: NAV,
      });
    }

    // The picker shows the provider's NAME, with the URL as secondary text.
    await chooseProvider(page);
    await expect(
      page.getByRole("combobox", { name: "Backstage provider" }).first(),
    ).toContainText(PROVIDER_NAME);

    // Import preview: the two annotated components are planned by their DISPLAY
    // name, with the stable folded key as secondary text.
    await expect(main.getByText(/2 to (create|update), 0 orphans/)).toBeVisible({
      timeout: NAV,
    });
    await expect(main.getByText("component:default/payments-api")).toBeVisible();
    await expect(main.getByText("component:default/search-indexer")).toBeVisible();
    await expect(main.getByText("Payments API", { exact: true })).toBeVisible();
    await expect(main.getByText(/backstage-backstage-default-component-payments-api/)).toBeVisible();
    await shot({ page, name: "bs-setup-import" });

    await setDarkAndSettle(page);
    await shot({ page, name: "bs-setup-import-dark" });
    // The entity and system cells must be readable in dark (regression guard for
    // the light-mode-text-on-dark bug the screenshot used to show).
    for (const text of ["component:default/payments-api", "Payments API"]) {
      const ratio = await contrastRatioOfCell({ page, text });
      expect(ratio, `contrast for "${text}" in dark`).toBeGreaterThanOrEqual(4.5);
    }
    await setLight(page);

    // Team sync: a dry run names the group's team, then applying it runs inline.
    await main.getByRole("button", { name: "Preview sync", exact: true }).click();
    await expect(main.getByText("Preview ready", { exact: false })).toBeVisible({
      timeout: NAV,
    });
    await expect(main.getByText("1 team, 0 members to add, 0 to remove")).toBeVisible();
    await expect(main.getByText("group:default/payments", { exact: true })).toBeVisible();
    // The unresolved member is explained inline, not left as a bare count.
    await expect(main.getByText("Unresolved members")).toBeVisible();
    await expect(main.getByText("user:default/jane")).toBeVisible();
    await shot({ page, name: "bs-setup-team-sync" });
    await setDarkAndSettle(page);
    await shot({ page, name: "bs-setup-team-sync-dark" });
    await setLight(page);
    await main.getByRole("button", { name: "Apply sync", exact: true }).click();
    await page.getByRole("button", { name: "Apply team sync", exact: true }).click();
    await expect(main.getByText("Team sync applied", { exact: false })).toBeVisible({
      timeout: NAV,
    });
    // The apply status replaces the preview status: exactly one status line.
    await expect(main.getByText("Preview ready", { exact: false })).toHaveCount(0);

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

    // Identity matching: the directory-key dry run shows the counts, and a zero
    // count chip is NOT toned as a warning.
    await main.getByRole("button", { name: "Run dry run", exact: true }).click();
    await expect(main.getByText("0 match", { exact: true })).toBeVisible({ timeout: NAV });
    await expect(main.getByText("1 no account yet", { exact: true })).toBeVisible();
    const ambiguousChip = main.getByText("0 ambiguous keys", { exact: true });
    await expect(ambiguousChip).toBeVisible();
    await expect(ambiguousChip).not.toHaveClass(/status-down|status-degraded/);
    await shotSection({ page, name: "bs-setup-identity", section: "Identity matching" });
    await setDarkAndSettle(page);
    await shotSection({ page, name: "bs-setup-identity-dark", section: "Identity matching" });
    await setLight(page);

    // Same SSO: the method card switches the key to the provider subject.
    await main.getByRole("button", { name: /Same SSO/ }).click();
    await expect(
      main.getByRole("combobox", { name: "Backstage user entity key" }),
    ).toContainText("backstage.io/oidc-sub");
    await main.getByRole("button", { name: "Run dry run", exact: true }).click();
    await expect(main.getByText("0 match", { exact: true })).toBeVisible({ timeout: NAV });

    // A real sync names the created systems by their DISPLAY name (the entity
    // title), never the folded provenance key.
    await orpc({ page, plugin: "gitops", proc: "triggerSync", input: { providerId: created.id } });
    const systemNames = async (): Promise<string[]> => {
      const systems = await orpc<{ systems: Array<{ name: string }> }>({
        page,
        plugin: "catalog",
        proc: "listSystems",
        input: {},
      });
      return systems.systems.map((system) => system.name);
    };
    await expect.poll(systemNames, { timeout: 60_000 }).toContain("Payments API");
    const names = await systemNames();
    expect(names.some((name) => name.startsWith("backstage-backstage-"))).toBe(false);
  });
});
