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
import { chromium, expect } from "@playwright/test";
import { startDevSession, type DevSession } from "./dev-session";
import { SCAFFOLD_ENTRIES, showsEntry, type ScaffoldEntry } from "./scaffold-entries";
import {
  bareEnv,
  runOrThrow,
  startTestRegistry,
  type TestRegistry,
} from "./test-registry";

const SCOPE = "matrix";

/** The entries of this run: one by name, a shard, or all. */
function selectedEntries({
  env = process.env,
}: { env?: Record<string, string | undefined> } = {}): ScaffoldEntry[] {
  const only = env.CHECKSTACK_SCAFFOLD_ONLY;
  if (only) {
    const picked = SCAFFOLD_ENTRIES.filter((entry) => only.split(",").includes(entry.id));
    if (picked.length === 0) throw new Error(`No scaffold named "${only}".`);
    return picked;
  }
  const [index, count] = (env.CHECKSTACK_SCAFFOLD_SHARD ?? "1/1").split("/").map(Number);
  return SCAFFOLD_ENTRIES.filter((_, position) => position % count! === index! - 1);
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
            env: { ...env, ...registry.cliEnv },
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

        it("packs what runs, and no tests", () => {
          const packages = path.join(workspace(), "packages");
          // The bundle tarball holds the others.
          const tarballs = ["*/dist/*.tgz", "*/.checkstack/pack/*.tgz"]
            .flatMap((glob) => [...new Bun.Glob(glob).scanSync({ cwd: packages, dot: true })])
            .filter((file) => !file.endsWith("-bundle.tgz"));
          expect(tarballs.length).toBeGreaterThan(0);
          for (const tarball of tarballs) {
            const files = runOrThrow({
              command: ["tar", "-tzf", path.join(packages, tarball)],
              cwd: workspace(),
              env,
            }).split("\n");
            expect(files, tarball).toContain("package/package.json");
            expect(files.filter((file) => /\.test\.|\/node_modules\//.test(file)), tarball).toEqual([]);
          }
        }, 60_000);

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
            await showsEntry({ page, session, entry });
          } finally {
            await browser.close();
          }
        }, 600_000);

        if (entry.id === "single" || entry.id === "packages") {
          it("bun run test:e2e passes for every persona", () => {
            if (!session) throw new Error("the dev server did not start");
            const directory =
              entry.id === "single"
                ? packageDir()
                : path.join(workspace(), "packages", `${entry.baseName}-frontend`);
            // The scaffold's config names the default port; this run has its own.
            const config = path.join(directory, "playwright.config.ts");
            const original = fs.readFileSync(config, "utf8");
            const own = original.replace(
              "createPlaywrightConfig()",
              `createPlaywrightConfig({ baseURL: "${session.appUrl}" })`,
            );
            expect(own).not.toBe(original);
            fs.writeFileSync(config, own);
            try {
              const run = (command: [string, ...string[]]) => runOrThrow({ command, cwd: directory, env });
              run(["bunx", "playwright", "install", "chromium"]);
              expect(run(["bun", "run", "test:e2e"])).toMatch(/\d+ passed/);
            } finally {
              fs.writeFileSync(config, original);
            }
          }, 600_000);
        }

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
