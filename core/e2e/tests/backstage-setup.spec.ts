import { createServer, type Server } from "node:http";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Browser verification for the Backstage setup page (phase P2b): the import
 * preview, the team sync and the identity mapping, each a dry run the admin
 * applies.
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

async function chooseProvider(page: Page): Promise<void> {
  await page.getByRole("combobox", { name: "Backstage provider" }).first().click();
  await page.getByRole("option", { name: TARGET }).first().click();
}

test.describe("backstage setup", () => {
  test("previews the import, syncs teams and dry-runs the identity mapping", async ({
    page,
  }) => {
    await orpc({
      page,
      plugin: "gitops",
      proc: "createProvider",
      input: {
        type: "backstage",
        config: {
          target: TARGET,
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

    // Import preview: the two annotated components are planned, with a deep link.
    await chooseProvider(page);
    await expect(main.getByText(/2 to (create|update), 0 orphans/)).toBeVisible({
      timeout: NAV,
    });
    await expect(main.getByText("component:default/payments-api")).toBeVisible();
    await expect(main.getByText("component:default/search-indexer")).toBeVisible();
    await shot({ page, name: "bs-setup-import" });
    await page.emulateMedia({ colorScheme: "dark" });
    await shot({ page, name: "bs-setup-import-dark" });
    await page.emulateMedia({ colorScheme: "light" });

    // Team sync: a dry run names the group's team, then applying it runs.
    await main.getByRole("button", { name: "Preview sync", exact: true }).click();
    await expect(main.getByText("1 team, 0 members to add, 0 to remove")).toBeVisible({
      timeout: NAV,
    });
    await expect(main.getByRole("cell", { name: "Payments", exact: true })).toBeVisible();
    await shot({ page, name: "bs-setup-team-sync" });
    await page.emulateMedia({ colorScheme: "dark" });
    await shot({ page, name: "bs-setup-team-sync-dark" });
    await page.emulateMedia({ colorScheme: "light" });
    await main.getByRole("button", { name: "Apply sync", exact: true }).click();
    await page.getByRole("button", { name: "Apply team sync", exact: true }).click();
    await expect(page.getByText("Team sync applied")).toBeVisible({ timeout: NAV });

    // Identity matching: the dry run shows the counts.
    await main.getByRole("button", { name: "Run dry run", exact: true }).click();
    await expect(main.getByText("0 match", { exact: true })).toBeVisible({ timeout: NAV });
    await expect(main.getByText("1 no account yet", { exact: true })).toBeVisible();
    await expect(main.getByText("0 ambiguous keys", { exact: true })).toBeVisible();
    await shot({ page, name: "bs-setup-identity" });

    await page.emulateMedia({ colorScheme: "dark" });
    await shot({ page, name: "bs-setup-identity-dark" });
    await page.emulateMedia({ colorScheme: "light" });
  });
});
