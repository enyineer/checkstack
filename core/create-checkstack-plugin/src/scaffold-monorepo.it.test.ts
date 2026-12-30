/**
 * The same promise as `scaffold-matrix.it.test.ts`, for a contributor of this
 * repository: `bun run create` for everything it can produce, then every check
 * CI runs on the result, and `bun run dev` in the new package.
 *
 * It scaffolds into a throwaway worktree of HEAD, so it never touches the
 * checkout it runs from (and does not see what is not committed).
 *
 *   CHECKSTACK_SCAFFOLD_MONOREPO=1 \
 *     bun test core/create-checkstack-plugin/src/scaffold-monorepo.it.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { startDevSession } from "./dev-session";
import { findMonorepoRoot } from "./local-registry";
import { SCAFFOLD_ENTRIES, showsEntry, type ScaffoldEntry } from "./scaffold-entries";
import { runOrThrow } from "./test-registry";

const ROOT = findMonorepoRoot({ from: path.dirname(fileURLToPath(import.meta.url)) });

/**
 * Guards that list by hand what the image ships. A new built-in plugin is added
 * to them when it is ready to ship, which no scaffold decides.
 */
const SHIPPING_DECISIONS: Record<string, string> = {
  "active-option-names.test.ts": "the queues and caches whose names are tested",
  "first-stable-release.test.ts": "the public packages that become 1.0",
  "notification-channel-contract.test.ts": "the channels whose delivery is tested",
  "speech-engine-plugins.test.ts": "the speech engines built into the image",
  "public-renderer-remotes.test.ts": "the public remotes copied into the image",
};

/** What a contributor types after `bun run create`. */
function createArgs({ entry }: { entry: ScaffoldEntry }): string[] {
  const args = entry.args.filter((arg) => arg !== "--with-backend-api");
  if (entry.family) return [...args, "--location", "plugins", "--yes"];
  return entry.id === "single"
    ? [...args, "--single", "--location", "plugins", "--yes"]
    : [...args, "--kind", "full", "--with-backend-api", "--location", "plugins", "--yes"];
}

describe.skipIf(!process.env.CHECKSTACK_SCAFFOLD_MONOREPO)(
  "every scaffold passes this repository's own checks",
  () => {
    let parent: string;
    let worktree: string;
    // No variable of the machine that runs this may stand in for a missing step.
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      CI: "true",
      NODE_ENV: "test",
    };
    const run = (command: readonly [string, ...string[]], cwd = worktree): string =>
      runOrThrow({ command, cwd, env, timeoutMs: 1_800_000 });

    beforeAll(() => {
      parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-monorepo-")));
      worktree = path.join(parent, "checkstack");
      runOrThrow({
        command: ["git", "worktree", "add", "--detach", worktree, "HEAD"],
        cwd: ROOT,
        env: process.env,
      });
      run(["bun", "install", "--frozen-lockfile"]);
      for (const entry of SCAFFOLD_ENTRIES) {
        run(["bun", "run", "create", ...createArgs({ entry })]);
      }
      run(["bun", "install"]);
      run(["bun", "run", "generate"]);
      // Checks that compare with the base branch need one. The checkout of this
      // job is shallow, so the plugins become a commit on top of HEAD, as a
      // contributor's are (the worktree is detached: no branch moves).
      run(["git", "add", "--all"]);
      run([
        "git",
        "-c",
        "user.name=scaffold",
        "-c",
        "user.email=scaffold@localhost",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--quiet",
        "--no-verify",
        "--message",
        "feat: add the scaffolded plugins",
      ]);
    }, 1_800_000);

    afterAll(() => {
      if (!worktree) return;
      runOrThrow({
        command: ["git", "worktree", "remove", "--force", worktree],
        cwd: ROOT,
        env: process.env,
      });
      fs.rmSync(parent, { recursive: true, force: true });
    }, 300_000);

    it("creates every package", () => {
      for (const entry of SCAFFOLD_ENTRIES) {
        expect(fs.existsSync(path.join(worktree, "plugins", entry.primary)), entry.id).toBe(true);
      }
    });

    it("typechecks", () => {
      run(["bun", "run", "typecheck"]);
    }, 1_800_000);

    it("lints and passes its own tests", () => {
      const names = SCAFFOLD_ENTRIES.flatMap(({ baseName }) =>
        fs
          .readdirSync(path.join(worktree, "plugins"))
          .filter((name) => name === baseName || name.startsWith(`${baseName}-`)),
      );
      const failures: string[] = [];
      for (const name of new Set(names)) {
        const cwd = path.join(worktree, "plugins", name);
        for (const command of [
          ["bunx", "eslint", ".", "--max-warnings", "0"],
          ["bun", "run", "test"],
        ] as const) {
          try {
            run(command, cwd);
          } catch (error) {
            failures.push(String(error));
          }
        }
      }
      expect(failures).toEqual([]);
    }, 1_800_000);

    it("passes the repository's guard tests", () => {
      const guards = fs
        .readdirSync(path.join(worktree, "scripts"))
        .filter((name) => name.endsWith(".test.ts") && !(name in SHIPPING_DECISIONS))
        .map((name) => `./scripts/${name}`);
      run(["bun", "run", "test", ...guards]);
    }, 1_800_000);

    it("passes `bun run check` after `bun run generate`", () => {
      // The storybook has its own CI job and no scaffold adds a story.
      run(["bun", "run", "check", "--skip", "check:storybook"]);
    }, 1_800_000);

    for (const entry of SCAFFOLD_ENTRIES) {
      it(`packs and runs ${entry.id}`, async () => {
        const cwd = path.join(worktree, "plugins", entry.primary);
        run(
          entry.primary === entry.baseName || (entry.family?.packageTypes.length === 1)
            ? ["bun", "run", "pack"]
            : ["bun", "run", "pack", "--", "--bundle"],
          cwd,
        );
        const session = await startDevSession({ cwd, env });
        const browser = await chromium.launch();
        try {
          const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
          await showsEntry({ page, session, entry });
        } finally {
          await browser.close();
          await session.stop();
        }
      }, 900_000);
    }
  },
);
