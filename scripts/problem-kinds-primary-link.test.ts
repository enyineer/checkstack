/**
 * Guard: every plugin that defines a problem kind also writes a PRIMARY story
 * link ("Open check", "Open run", ...) for it.
 *
 * Without one the problem page offers no next step ("GitOps sync failing" with
 * nowhere to go). The kinds live in `<plugin>-common/src/problems.ts`; the
 * stories are built in the matching `<plugin>-backend`, which must mention
 * `"primary"` as a story link role in non-test source.
 */
import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function kindPackages(): string[] {
  const found: string[] = [];
  for (const area of ["core", "plugins"]) {
    for (const dir of readdirSync(path.join(ROOT, area))) {
      const file = path.join(ROOT, area, dir, "src", "problems.ts");
      if (!dir.endsWith("-common") || !existsSync(file)) continue;
      if (readFileSync(file, "utf8").includes("defineProblemKind(")) {
        found.push(path.join(area, dir));
      }
    }
  }
  return found;
}

function sourceFiles({ dir }: { dir: string }): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles({ dir: full }));
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

describe("problem kinds offer a next step", () => {
  const packages = kindPackages();

  it("finds the problem-kind packages", () => {
    expect(packages.length).toBeGreaterThan(5);
  });

  for (const common of packages) {
    it(`${common}: the backend writes a primary story link`, () => {
      const backend = common.replace(/-common$/, "-backend");
      const srcDir = path.join(ROOT, backend, "src");
      expect(existsSync(srcDir)).toBe(true);
      const mentionsPrimary = sourceFiles({ dir: srcDir }).some((file) =>
        /["']primary["']/.test(readFileSync(file, "utf8")),
      );
      expect(mentionsPrimary).toBe(true);
    });
  }
});
