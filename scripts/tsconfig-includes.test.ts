import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const ROOT = path.join(import.meta.dirname, "..");

const tsconfigSchema = z.object({ include: z.array(z.string()).default([]) });

/** What TypeScript makes of an entry: a plain folder means everything in it. */
function matchesAFile({ dir, entry }: { dir: string; entry: string }): boolean {
  const patterns = /[*?]/.test(entry) ? [entry] : [entry, `${entry}/**/*`];
  return patterns.some(
    (pattern) =>
      !new Bun.Glob(pattern)
        .scanSync({ cwd: dir, dot: true, onlyFiles: true })
        .next().done,
  );
}

// A package with references and no matching file is not an error for
// TypeScript: `src*` instead of `src/**/*` left a package unchecked unnoticed.
test("every `include` of a package's tsconfig matches a file", () => {
  const files = [
    ...new Bun.Glob("{core,plugins}/*/tsconfig.json").scanSync({ cwd: ROOT }),
  ];
  expect(files.length).toBeGreaterThan(200);
  const unmatched = files.flatMap((file) => {
    const { include } = tsconfigSchema.parse(
      Bun.JSONC.parse(readFileSync(path.join(ROOT, file), "utf8")),
    );
    const dir = path.join(ROOT, path.dirname(file));
    return include
      .filter((entry) => !matchesAFile({ dir, entry }))
      .map((entry) => `${file}: ${entry}`);
  });
  expect(unmatched).toEqual([]);
});
