/**
 * The promise of the getting-started guide, for everything the scaffolder can
 * produce: a newcomer with only Bun runs the published CLI, `bun install` and
 * every script of the workspace, all of it passes the first time, and
 * `bun run dev` shows a signed-in page with their contribution on it.
 *
 * Nothing here reads this repository's sources: the packages come from a
 * throwaway registry as `bun publish` makes them, and the environment holds Bun,
 * git and `HOME` and nothing else, so a file missing from a tarball or a variable
 * CI happens to set cannot hide a broken first run.
 *
 * Heavy, so it is its own CI job (`scaffold_matrix` in `pr-checks.yml`), split
 * with `CHECKSTACK_SCAFFOLD_SHARD=<n>/<of>`. Locally, run one entry:
 *
 *   CHECKSTACK_SCAFFOLD_MATRIX=1 CHECKSTACK_SCAFFOLD_ONLY=notification-channel \
 *     bun test core/create-checkstack-plugin/src/scaffold-matrix.it.test.ts
 */
import { afterAll, beforeAll, describe, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
// Playwright's `expect` also handles value assertions.
import { chromium, expect, type Browser } from "@playwright/test";
import {
  familyBaseName,
  PLUGIN_FAMILIES,
  titleOf,
  type PluginFamily,
} from "@checkstack/scripts/scaffold";
import { REVEAL, startDevSession, type DevSession } from "./dev-session";
import {
  bareEnv,
  runOrThrow,
  startTestRegistry,
  type TestRegistry,
} from "./test-registry";

/** The name typed for every family: `acme` becomes `healthcheck-acme`. */
const FAMILY_NAME = "acme";
const SCOPE = "matrix";

interface Entry {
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

const ENTRIES: Entry[] = [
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
  ...PLUGIN_FAMILIES.map((family): Entry => {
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

/** The entries of this run: one by name, a shard, or all. */
function selectedEntries({
  env = process.env,
}: { env?: Record<string, string | undefined> } = {}): Entry[] {
  const only = env.CHECKSTACK_SCAFFOLD_ONLY;
  if (only) {
    const picked = ENTRIES.filter((entry) => only.split(",").includes(entry.id));
    if (picked.length === 0) throw new Error(`No scaffold named "${only}".`);
    return picked;
  }
  const [index, count] = (env.CHECKSTACK_SCAFFOLD_SHARD ?? "1/1").split("/").map(Number);
  return ENTRIES.filter((_, position) => position % count! === index! - 1);
}

const CHECK_SCRIPTS = ["doctor", "compat", "typecheck", "lint", "test", "generate", "pack"];

describe.skipIf(!process.env.CHECKSTACK_SCAFFOLD_MATRIX)(
  "every scaffold works the first time (published packages, empty environment)",
  () => {
    let registry: TestRegistry;
    let env: NodeJS.ProcessEnv;

    beforeAll(async () => {
      registry = await startTestRegistry({ prefix: "scaffold-matrix-" });
      env = bareEnv({ tmpRoot: registry.tmpRoot, extra: registry.env });
    }, 900_000);

    afterAll(async () => {
      await registry?.stop();
    }, 120_000);

    for (const entry of selectedEntries()) {
      describe(entry.id, () => {
        // The directory is what the author typed, the plugin id may be longer.
        const workspace = () => path.join(registry.tmpRoot, entry.id, entry.args[0]!);
        const packageDir = () => path.join(workspace(), "packages", entry.primary);
        let session: DevSession | undefined;

        afterAll(async () => {
          await session?.stop();
          fs.rmSync(path.join(registry.tmpRoot, entry.id), { recursive: true, force: true });
        }, 120_000);

        it("scaffolds with the published CLI and installs", () => {
          const cwd = path.join(registry.tmpRoot, entry.id);
          fs.mkdirSync(cwd);
          const output = runOrThrow({
            command: [
              "bunx",
              "create-checkstack-plugin@latest",
              ...entry.args,
              "--scope",
              SCOPE,
              "--yes",
            ],
            cwd,
            env,
          });
          expect(output).toContain("Next steps");
          runOrThrow({ command: ["bun", "install"], cwd: workspace(), env });

          // The scaffold was committed: nothing installed may be part of it.
          const tracked = runOrThrow({ command: ["git", "ls-files"], cwd: workspace(), env });
          expect(tracked).toContain(".gitignore");
          expect(tracked).not.toContain("node_modules");
          const untracked = runOrThrow({
            command: ["git", "status", "--porcelain"],
            cwd: workspace(),
            env,
          });
          expect(untracked.trim().split("\n")).toEqual(["?? bun.lock"]);
        }, 900_000);

        it("holds one copy of every singleton", () => {
          const store = path.join(workspace(), "node_modules", ".bun");
          const versions = (name: string) =>
            fs
              .readdirSync(store)
              .filter((dir) => dir.startsWith(`${name.replace("/", "+")}@`))
              .map((dir) => dir.replace(/\+[0-9a-f]+$/, ""));
          for (const name of [
            "react",
            "react-dom",
            "react-router",
            "@tanstack/react-query",
            "zod",
            "drizzle-orm",
            "@checkstack/common",
            "@checkstack/frontend-api",
            "@orpc/contract",
            "@orpc/server",
            "better-auth",
            "@types/node",
          ]) {
            expect([...new Set(versions(name))], name).toHaveLength(1);
          }
        });

        for (const script of CHECK_SCRIPTS) {
          it(`bun run ${script} passes`, () => {
            const output = runOrThrow({
              command: ["bun", "run", script],
              cwd: workspace(),
              env,
            });
            if (script !== "generate") return;
            // The shipped migration matches the schema; no tables is no error.
            expect(output).toMatch(
              entry.hasTables ? /No schema changes/ : /this plugin has no tables/,
            );
          }, 600_000);
        }

        if (entry.hasTables) {
          it("generates a migration for a changed schema", () => {
            const src = path.join(packageDir(), entry.id === "single" ? "src/backend" : "src");
            const file = path.join(src, "schema.ts");
            fs.writeFileSync(
              file,
              fs
                .readFileSync(file, "utf8")
                .replace(`description: text("description"),`, `$&\n  note: text("note"),`),
            );
            runOrThrow({ command: ["bun", "run", "generate"], cwd: workspace(), env });
            const migrations = fs
              .readdirSync(path.join(packageDir(), "drizzle"))
              .filter((name) => name.endsWith(".sql"));
            expect(migrations).toHaveLength(2);
            const added = migrations.find((name) => name.startsWith("0001"));
            expect(
              fs.readFileSync(path.join(packageDir(), "drizzle", added!), "utf8"),
            ).toContain(`ADD COLUMN "note"`);
          }, 120_000);
        }

        it("bun run dev shows the contribution to a signed-in administrator", async () => {
          session = await startDevSession({ cwd: packageDir(), env });
          const browser = await chromium.launch();
          const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
          try {
            await page.goto(session.appUrl);
            await expect(page.getByText("Dev User").first()).toBeVisible({ timeout: 120_000 });
            await (entry.family
              ? showsFamily({ page, session, family: entry.family })
              : showsPlugin({ page, session, title: titleOf({ name: entry.baseName }) }));
          } catch (error) {
            throw new Error(
              `${String(error)}\n\nPage: ${page.url()}\n${await page.locator("body").innerText()}\n\nDev server:\n${session.output()}`,
              { cause: error },
            );
          } finally {
            await browser.close();
          }
        }, 600_000);

        it("shows a syntax error on save and recovers on the next one", async () => {
          if (!session) throw new Error("the dev server did not start");
          const file = path.join(
            packageDir(),
            entry.id === "single" ? "src/backend/index.ts" : "src/index.ts",
          );
          const original = fs.readFileSync(file, "utf8");

          let from = session.output().length;
          fs.writeFileSync(file, `${original}\nconst broken = = 1;\n`);
          await session.waitFor({ text: "Fix it and save", from });
          const line = original.split("\n").length + 1;
          expect(session.output().slice(from)).toContain(`${path.basename(file)}:${line}:`);

          from = session.output().length;
          fs.writeFileSync(file, original);
          await session.waitFor({ text: "Ready:", from });
          expect((await fetch(`${session.appUrl}/api/auth/v1/getMyAccessRules`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ json: {} }),
          })).status).toBe(200);
        }, 300_000);
      });
    }
  },
);

type Page = Awaited<ReturnType<Browser["newPage"]>>;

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
}

/** The plain scaffold: open its page from the sidebar, add an item, delete it. */
async function showsPlugin({
  page,
  title,
}: {
  page: Page;
  session: DevSession;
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
  await page.getByRole("button", { name: "Delete First item" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No items yet")).toBeVisible();
}
