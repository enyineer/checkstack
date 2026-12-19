/**
 * Guard: the integration lane and CI never run install (lifecycle) scripts of
 * public packages. A `postinstall` of anything pulled from npm (a scaffolded
 * plugin's dependencies, the test registry itself) is arbitrary code on the
 * runner, so every package install an integration test or the PR workflow
 * performs passes `--ignore-scripts`. The product's own plugin installer does
 * the same (`install-from-tarball.ts`).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/** `args: ["install", ...]`-style argument arrays that install packages. */
const ARGS_INSTALL = /args:\s*\[\s*"(?:install|add|i|ci)"[^\]]*\]/g;
/** Shell lines that install packages (`npx --yes x`, `npm install`, `bun add`). */
const SHELL_INSTALL = /\b(?:npx\s+--yes|npm\s+(?:install|i|ci)|bun\s+(?:install|add))\b/;

export function testInstallOffenders({ source }: { source: string }): string[] {
  return [...source.matchAll(ARGS_INSTALL)]
    .map((match) => match[0])
    .filter((call) => !call.includes('"--ignore-scripts"'));
}

export function workflowInstallOffenders({ source }: { source: string }): string[] {
  return source
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .filter((line) => SHELL_INSTALL.test(line))
    .filter((line) => !line.includes("--ignore-scripts"));
}

describe("integration installs never run package scripts", () => {
  it("every install in an integration test passes --ignore-scripts", () => {
    const offenders = [
      ...new Glob("{core,plugins,scripts}/**/*.it.test.ts").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !file.includes("node_modules"))
      .flatMap((file) =>
        testInstallOffenders({
          source: readFileSync(path.join(ROOT, file), "utf8"),
        }).map((call) => `${file}: ${call}`),
      );
    expect(offenders).toEqual([]);
  });

  it("every install in the PR workflow passes --ignore-scripts", () => {
    const source = readFileSync(
      path.join(ROOT, ".github/workflows/pr-checks.yml"),
      "utf8",
    );
    expect(workflowInstallOffenders({ source })).toEqual([]);
  });

  it("recognises the patterns", () => {
    expect(
      testInstallOffenders({ source: 'run({ command: "bun", args: ["install"] })' }),
    ).toHaveLength(1);
    expect(
      testInstallOffenders({
        source: 'run({ command: "bun", args: ["install", "--ignore-scripts"] })',
      }),
    ).toEqual([]);
    expect(workflowInstallOffenders({ source: '  npx --yes "verdaccio@7"' })).toHaveLength(1);
    expect(
      workflowInstallOffenders({ source: '  npx --yes --ignore-scripts "verdaccio@7"' }),
    ).toEqual([]);
  });
});
