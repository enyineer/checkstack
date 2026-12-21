import { createServer, type Server } from "node:http";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { setDarkAndSettle, setLight } from "./support/theme";

/**
 * Browser verification for the embed and Backstage settings pages (phase P1a),
 * with screenshots.
 *
 * Two surfaces against the real boot-once backend:
 *  1. Settings > Organization > Embeds (`/settings/embeds`): the three host
 *     surfaces and the widgets each contributes.
 *  2. Settings > Organization > Backstage links (`/settings/backstage-links`):
 *     the link review.
 *
 * The component-to-system links are NO LONGER seeded with SQL: the test stands
 * up a tiny Backstage catalog, points a real `backstage` GitOps provider at it
 * and triggers a sync, so the Checkstack reporter (the annotation-link reporter
 * on the post-sync hook) reads the catalog and stores the links through the
 * same path `backstage.reportEntityLink` uses. An entity annotated
 * `checkstack.dev/import` is imported, so its link carries the `imported`
 * provenance.
 *
 * Data is namespaced per run so the shared, parallel boot-once database never
 * collides.
 */

// Screenshots are captured light-theme at 1440x900.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const PROVIDER_NAME = `Backstage links ${NS}`;
/** The stub catalog's port, bound at `beforeAll` (ephemeral, so parallel runs never collide). */
let catalogPort = 0;
function target(): string {
  return `http://127.0.0.1:${catalogPort}/${NS}`;
}

const PAYMENTS_SYSTEM = `Payments ${NS}`;
const SEARCH_SYSTEM = `Search ${NS}`;
const LEDGER_SYSTEM = `Ledger ${NS}`;
const CLAIM_REF = `component:default/payments-${NS}`;
const SUGGEST_REF = `component:default/search-${NS}`;
const IMPORT_REF = `component:default/ledger-${NS}`;

const NAV = 30_000;
const REPORT = 90_000;

interface CatalogItem {
  apiVersion: string;
  kind: string;
  metadata: {
    name: string;
    namespace: string;
    title?: string;
    annotations?: Record<string, string>;
  };
  spec?: { members: string[] };
}

let catalog: { items: CatalogItem[] } = { items: [] };
let catalogServer: Server;

test.beforeAll(async () => {
  catalogServer = createServer((req, res) => {
    if (req.url?.includes("/api/catalog/entities")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(catalog));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => catalogServer.listen(0, "127.0.0.1", resolve));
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

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Create a catalog system as the admin session and return its id. */
async function createSystem({ page, name }: { page: Page; name: string }): Promise<string> {
  const system = await orpc<{ id: string }>({
    page,
    plugin: "catalog",
    proc: "createSystem",
    input: { name },
  });
  return system.id;
}

/** Create the Backstage import provider pointing at the fake catalog. */
async function createProvider({ page }: { page: Page }): Promise<string> {
  const provider = await orpc<{ id: string }>({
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
        kinds: ["component"],
      },
    },
  });
  return provider.id;
}

/** The system id of a created system, by its display name (polled). */
async function systemIdByName({ page, name }: { page: Page; name: string }): Promise<string> {
  let found: string | undefined;
  await expect
    .poll(
      async () => {
        const { systems } = await orpc<{ systems: Array<{ id: string; name: string }> }>({
          page,
          plugin: "catalog",
          proc: "listSystems",
          input: {},
        });
        found = systems.find((system) => system.name === name)?.id;
        return found ?? null;
      },
      { timeout: REPORT },
    )
    .not.toBeNull();
  return found!;
}

/** Poll the link review entry until the reporter stored the link. */
async function linkEntry({
  page,
  entityRef,
  systemId,
}: {
  page: Page;
  entityRef: string;
  systemId: string;
}): Promise<{ provenance: string; location: string }> {
  let entry: { provenance: string; location: string } | null = null;
  await expect
    .poll(
      async () => {
        entry = await orpc<{ provenance: string; location: string } | null>({
          page,
          plugin: "backstage",
          proc: "getLinkReviewEntry",
          input: { entityRef, systemId },
        });
        return entry?.provenance ?? null;
      },
      { timeout: REPORT },
    )
    .not.toBeNull();
  return entry!;
}

test.describe("embed and backstage settings", () => {
  // The stub catalog and the created entities are shared module state, so the
  // tests run serially in one worker (and the stub binds one ephemeral port).
  test.describe.configure({ mode: "serial" });

  test("the Embeds page shows every host surface and its widgets", async ({ page }) => {
    await page.goto("/settings/embeds", { timeout: NAV });
    await expect(page.getByRole("heading", { name: "Embeds", level: 1 })).toBeVisible({
      timeout: NAV,
    });

    const body = page.getByRole("main");
    await expect(body.getByRole("region", { name: "Where widgets appear" })).toBeVisible({
      timeout: NAV,
    });
    for (const surface of ["Backstage entity tab", "Backstage entity card", "Backstage home page"]) {
      await expect(body.getByText(surface, { exact: true })).toBeVisible();
    }
    await expect(body.getByRole("switch", { name: "Show widgets" })).toHaveCount(3);
    await expect(body.getByRole("combobox", { name: "Widgets to hide" })).toHaveCount(3);

    await shot({ page, name: "bs-embeds-settings" });
  });

  test("the Backstage links page reviews claims, suggestions and imported links", async ({
    page,
  }) => {
    const paymentsSystemId = await createSystem({ page, name: PAYMENTS_SYSTEM });
    await createSystem({ page, name: SEARCH_SYSTEM });
    catalog = {
      items: [
        {
          apiVersion: "backstage.io/v1alpha1",
          kind: "Component",
          metadata: {
            name: `payments-${NS}`,
            namespace: "default",
            annotations: {
              "checkstack.dev/system-id": paymentsSystemId,
              "backstage.io/managed-by-location":
                "url:https://github.com/acme/payments/catalog-info.yaml",
            },
          },
        },
        {
          apiVersion: "backstage.io/v1alpha1",
          kind: "Component",
          metadata: {
            name: `search-${NS}`,
            namespace: "default",
            // Linked to the PAYMENTS system, so the review knows the entity; its
            // name still matches the SEARCH system, which is the suggestion.
            annotations: {
              "checkstack.dev/system-id": paymentsSystemId,
              "backstage.io/managed-by-location":
                "url:https://github.com/acme/search/catalog-info.yaml",
            },
          },
        },
        {
          apiVersion: "backstage.io/v1alpha1",
          kind: "Component",
          metadata: {
            name: `ledger-${NS}`,
            namespace: "default",
            title: LEDGER_SYSTEM,
            annotations: { "checkstack.dev/import": "true" },
          },
        },
      ],
    };
    const providerId = await createProvider({ page });
    await orpc({ page, plugin: "gitops", proc: "triggerSync", input: { providerId } });

    // The reporter read the catalog and stored the annotation link (real path).
    const claim = await linkEntry({
      page,
      entityRef: CLAIM_REF,
      systemId: paymentsSystemId,
    });
    expect(claim.provenance).toBe("annotation");
    expect(claim.location).toBe("catalog-info.yaml in acme/payments");

    // The import created a system and the reporter stored an `imported` link.
    const ledgerSystemId = await systemIdByName({ page, name: LEDGER_SYSTEM });
    const imported = await linkEntry({ page, entityRef: IMPORT_REF, systemId: ledgerSystemId });
    expect(imported.provenance).toBe("imported");

    // The search entity is linked to PAYMENTS too (so the review knows it), which
    // is what makes it eligible for a name suggestion against the SEARCH system.
    const suggestClaim = await linkEntry({
      page,
      entityRef: SUGGEST_REF,
      systemId: paymentsSystemId,
    });
    expect(suggestClaim.provenance).toBe("annotation");

    await page.goto("/settings/backstage-links", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Backstage links", level: 1 }),
    ).toBeVisible({ timeout: NAV });

    // Claims: the annotation link the manager sees, scoped to their systems.
    const claimRow = page.getByRole("row", { name: new RegExp(`payments-${NS}`) });
    await expect(claimRow).toBeVisible({ timeout: NAV });
    await expect(claimRow.getByText(PAYMENTS_SYSTEM, { exact: true })).toBeVisible();
    await expect(
      claimRow.getByText("catalog-info.yaml in acme/payments", { exact: true }),
    ).toBeVisible();
    await shot({ page, name: "bs-backstage-claims" });
    await setDarkAndSettle(page);
    await shot({ page, name: "bs-backstage-claims-dark" });
    await setLight(page);

    // Suggestions: a readable system whose name matches an unlinked entity.
    await page.getByRole("button", { name: "Suggested", exact: true }).click();
    const suggestionRow = page.getByRole("row", { name: new RegExp(`search-${NS}`) });
    await expect(suggestionRow).toBeVisible({ timeout: NAV });
    await expect(suggestionRow.getByText(SEARCH_SYSTEM, { exact: true })).toBeVisible();
  });

  test("rejecting a claim moves it to the ignored list, and restoring returns it", async ({
    page,
  }) => {
    const systemId = await createSystem({ page, name: `Reject ${NS}` });
    const rejectRef = `component:default/reject-${NS}`;
    catalog = {
      items: [
        {
          apiVersion: "backstage.io/v1alpha1",
          kind: "Component",
          metadata: {
            name: `reject-${NS}`,
            namespace: "default",
            annotations: {
              "checkstack.dev/system-id": systemId,
              "backstage.io/managed-by-location":
                "url:https://github.com/acme/reject/catalog-info.yaml",
            },
          },
        },
      ],
    };
    const providerId = await createProvider({ page });
    await orpc({ page, plugin: "gitops", proc: "triggerSync", input: { providerId } });
    await linkEntry({ page, entityRef: rejectRef, systemId });

    await page.goto("/settings/backstage-links", { timeout: NAV });
    const row = page.getByRole("row", { name: new RegExp(`reject-${NS}`) });
    await expect(row).toBeVisible({ timeout: NAV });
    await row.getByRole("button", { name: "Reject link", exact: true }).click();

    // Gone from claims.
    await expect(page.getByText(`reject-${NS}`, { exact: true })).toHaveCount(0, { timeout: NAV });

    // Present on the rejected tab, with the audit line, and restorable.
    await page.getByRole("button", { name: "Rejected", exact: true }).click();
    const ignoredRow = page.getByRole("row", { name: new RegExp(`reject-${NS}`) });
    await expect(ignoredRow).toBeVisible({ timeout: NAV });
    await ignoredRow.getByRole("button", { name: "Restore", exact: true }).click();

    await page.getByRole("button", { name: "Claimed by annotation", exact: true }).click();
    await expect(page.getByRole("row", { name: new RegExp(`reject-${NS}`) })).toBeVisible({
      timeout: NAV,
    });
  });
});
