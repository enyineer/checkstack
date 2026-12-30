import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import ts from "typescript";

/**
 * Guard: every Storybook story is typechecked by `bun run typecheck`.
 *
 * Stories used to sit outside every tsconfig `include`, so they rotted
 * silently: props that no longer existed (`icon` on `PageHeader`), removed
 * Button and Badge variants, a `FormDefinition` passed where a schema was
 * expected, and `@storybook/react` imported by packages that did not declare
 * it. Each package that ships a `stories/` folder must list it (and core/ui
 * its `.storybook` config) in its tsconfig `include`, so story drift fails the
 * typecheck like any other code.
 */

const ROOT = join(import.meta.dir, "..");

// TypeScript skips a folder whose name starts with a dot unless a pattern names
// its files: a bare ".storybook" was listed and still never typechecked.
const STORYBOOK_CONFIG = ".storybook/**/*";

/** What a package's tsconfig must include for its stories. */
function requiredStoryIncludes({
  hasStorybookConfig,
}: {
  hasStorybookConfig: boolean;
}): string[] {
  return hasStorybookConfig ? ["stories", STORYBOOK_CONFIG] : ["stories"];
}

/** The required entries missing from a tsconfig's `include` list. */
function missingStoryIncludes({
  include,
  required,
}: {
  include: readonly string[];
  required: readonly string[];
}): string[] {
  const normalized = new Set(include.map((entry) => entry.replace(/^\.\//, "").replace(/\/$/, "")));
  return required.filter((entry) => !normalized.has(entry));
}

function readInclude({ tsconfigPath }: { tsconfigPath: string }): string[] {
  const parsed = ts.parseConfigFileTextToJson(tsconfigPath, readFileSync(tsconfigPath, "utf8"));
  if (parsed.error) throw new Error(`${tsconfigPath}: cannot parse`);
  const include: unknown = parsed.config?.include;
  return Array.isArray(include) ? include.filter((entry): entry is string => typeof entry === "string") : [];
}

describe("stories are typechecked", () => {
  test("every package with stories includes them in its tsconfig", async () => {
    const packageDirs = new Set<string>();
    for (const pattern of ["core/*/stories/**/*.stories.{ts,tsx}", "plugins/*/stories/**/*.stories.{ts,tsx}"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        packageDirs.add(file.split("/").slice(0, 2).join("/"));
      }
    }
    expect(packageDirs.size).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const packageDir of [...packageDirs].toSorted()) {
      const tsconfigPath = join(ROOT, packageDir, "tsconfig.json");
      if (!existsSync(tsconfigPath)) {
        offenders.push(`${packageDir}: no tsconfig.json`);
        continue;
      }
      const missing = missingStoryIncludes({
        include: readInclude({ tsconfigPath }),
        required: requiredStoryIncludes({
          hasStorybookConfig: existsSync(join(ROOT, packageDir, ".storybook")),
        }),
      });
      if (missing.length > 0) {
        offenders.push(`${dirname(tsconfigPath).slice(ROOT.length + 1)}/tsconfig.json: add ${missing.join(", ")} to "include"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches a tsconfig that leaves the stories out", () => {
    expect(missingStoryIncludes({ include: ["src", ".storybook"], required: ["stories", STORYBOOK_CONFIG] })).toEqual([
      "stories",
      STORYBOOK_CONFIG,
    ]);
    expect(missingStoryIncludes({ include: ["src", "./stories/"], required: ["stories"] })).toEqual([]);
  });
});
