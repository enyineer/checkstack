/**
 * Everything the scaffolder can produce, and where each shows up in the app.
 * Shared by the standalone matrix and the monorepo matrix.
 */
import { expect, type Page } from "@playwright/test";
import {
  familyBaseName,
  PLUGIN_FAMILIES,
  titleOf,
  type FamilyId,
  type PluginFamily,
} from "@checkstack/scripts/scaffold";
import type { DevSession } from "./dev-session";

/** The name typed for every family: `acme` becomes `healthcheck-acme`. */
const FAMILY_NAME = "acme";
export interface ScaffoldEntry {
  id: string;
  /** What the author types after the CLI's name. */
  args: string[];
  /** The plugin id, which is also the stem of its package names. */
  baseName: string;
  /** The package `bun run dev` runs in, below `packages/`. */
  primary: string;
  hasTables: boolean;
  family?: PluginFamily;
}

export const SCAFFOLD_ENTRIES: ScaffoldEntry[] = [
  {
    id: "single",
    args: ["my-widget"],
    baseName: "my-widget",
    primary: "my-widget",
    hasTables: true,
  },
  {
    id: "packages",
    args: ["my-gadget", "--with-backend-api"],
    baseName: "my-gadget",
    primary: "my-gadget-backend",
    hasTables: true,
  },
  ...PLUGIN_FAMILIES.map((family): ScaffoldEntry => {
    const baseName = familyBaseName({ family, name: FAMILY_NAME });
    return {
      id: family.id,
      args: [FAMILY_NAME, "--family", family.id],
      baseName,
      primary: `${baseName}-backend`,
      hasTables: false,
      family,
    };
  }),
];

/** Open the list of a select and leave it open. */
const openSelect = (page: Page, name: RegExp) => page.getByRole("combobox", { name }).click();
const click = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name }).first().click();

/**
 * How to reach a family's contribution on its host's page, after opening
 * `family.seeIt.path`. A family without an entry is on the page itself.
 */
const REVEAL: Partial<Record<FamilyId, (args: { page: Page }) => Promise<void>>> = {
  "healthcheck-strategy": ({ page }) => click(page, "More types"),
  "automation-action": ({ page }) => click(page, "Add step"),
  "cache-backend": ({ page }) => page.getByText("In-memory cache", { exact: true }).first().click(),
  "queue-backend": ({ page }) => page.getByText("In-memory queue", { exact: true }).first().click(),
  "status-widget": async ({ page }) => {
    await page.getByLabel("Title").first().fill("Matrix");
    await click(page, "Create status page");
    await openSelect(page, /Add a block/);
  },
  "dashboard-widget": async ({ page }) => {
    await click(page, "New dashboard");
    await page.getByLabel(/^Title/).fill("Matrix");
    await openSelect(page, /System/);
    await page.getByRole("option", { name: /No system/ }).click();
    await click(page, "Create dashboard");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Ready-made panel/ }).click();
  },
};

/** A family's contribution, on its host's own page. */
async function showsFamily({
  page,
  session,
  family,
}: {
  page: Page;
  session: DevSession;
  family: PluginFamily;
}): Promise<void> {
  await page.goto(`${session.appUrl}${family.seeIt.path}`);
  await REVEAL[family.id]?.({ page });
  await expect(page.getByText(/\bAcme\b/).first()).toBeVisible({ timeout: 60_000 });
  if (family.id === "automation-action") await showsCodeEditor({ page });
}

/**
 * The UI kit's code editor works from an npm install: its workers are files of
 * another package. Colored tokens (`mtk1`, `mtk5`) prove that they load.
 */
async function showsCodeEditor({ page }: { page: Page }): Promise<void> {
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "YAML" }).click();
  await expect(page.locator('.monaco-editor .view-lines [class^="mtk"]').first()).toBeVisible({
    timeout: 60_000,
  });
}

/** The plain scaffold: open its page from the sidebar, add an item, delete it. */
async function showsPlugin({
  page,
  title,
}: {
  page: Page;
  title: string;
}): Promise<void> {
  await page.getByRole("link", { name: "Explore" }).first().click();
  await page.getByRole("link", { name: title }).first().click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(page.getByText("No items yet")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "New item" }).click();
  await page.getByLabel(/^Name/).fill("First item");
  await page.getByRole("button", { name: "Create item" }).click();
  await expect(page.getByRole("cell", { name: "First item", exact: true })).toBeVisible();
  // A `defaultNow()` column and the browser agree on what time it is.
  await expect(page.getByText(/less than a minute ago|just now|now/i).first()).toBeVisible();
  await page.getByRole("button", { name: "More actions for First item" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete item" }).click();
  await expect(page.getByText("No items yet")).toBeVisible();
}

/** The entry's contribution on the page an author is told to open, signed in. */
export async function showsEntry({
  page,
  session,
  entry,
}: {
  page: Page;
  session: DevSession;
  entry: ScaffoldEntry;
}): Promise<void> {
  try {
    await page.goto(session.appUrl);
    await expect(page.getByText("Dev User").first()).toBeVisible({ timeout: 120_000 });
    await (entry.family
      ? showsFamily({ page, session, family: entry.family })
      : showsPlugin({ page, title: titleOf({ name: entry.baseName }) }));
  } catch (error) {
    throw new Error(
      `${String(error)}\n\nPage: ${page.url()}\n${await page.locator("body").textContent()}\n\nDev server:\n${session.output()}`,
      { cause: error },
    );
  }
}
