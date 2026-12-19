/**
 * Guard: every `<Toggle>` (the `role="switch"` of `@checkstack/ui`) has an
 * accessible name (UX critic M12: Sign-in, Settings > Health checks, Telemetry,
 * Script packages and the automation editor had unnamed switches).
 *
 * The `Toggle` type already requires `aria-label`, `aria-labelledby` or `id`.
 * An `id` only names the switch when a `<Label htmlFor>` with the SAME
 * expression is rendered next to it, which the compiler cannot see, so this
 * test checks that a switch named by `id` has its `htmlFor` in the same file.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function listTsx(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "stories") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listTsx(full, out);
    else if (entry.endsWith(".tsx") && !entry.includes(".test.")) out.push(full);
  }
  return out;
}

const sources = ["core", "plugins"].flatMap((root) =>
  readdirSync(path.join(ROOT, root))
    .map((name) => path.join(ROOT, root, name, "src"))
    .filter((dir) => {
      try {
        return statSync(dir).isDirectory();
      } catch {
        return false;
      }
    })
    .flatMap((dir) => listTsx(dir)),
);

/** Files that use the shared switch (imported from `@checkstack/ui` or the ui package itself). */
const usesSharedToggle = (file: string, source: string): boolean =>
  /import\s*\{[^}]*\bToggle\b[^}]*\}\s*from\s*["']@checkstack\/ui["']/.test(source) ||
  (file.includes(`${path.sep}core${path.sep}ui${path.sep}`) &&
    /from\s*["']\.\/Toggle["']|from\s*["']\.\.\/Toggle["']/.test(source));

export function unnamedToggles({
  file,
  source,
}: {
  file: string;
  source: string;
}): string[] {
  if (!usesSharedToggle(file, source)) return [];
  const problems: string[] = [];
  for (const match of source.matchAll(/<Toggle\b([\s\S]*?)\/>/g)) {
    const attributes = match[1];
    if (/\baria-label(ledby)?=/.test(attributes)) continue;
    const id = /\bid=(\{[^}]*\}|"[^"]*")/.exec(attributes)?.[1];
    if (!id) {
      problems.push(`${path.relative(ROOT, file)}: <Toggle> without a name`);
      continue;
    }
    if (!source.includes(`htmlFor=${id}`)) {
      problems.push(
        `${path.relative(ROOT, file)}: <Toggle id=${id}> has no <Label htmlFor=${id}>`,
      );
    }
  }
  return problems;
}

describe("every switch has an accessible name", () => {
  it("finds the shared switch in use", () => {
    expect(
      sources.filter((file) => readFileSync(file, "utf8").includes("<Toggle")).length,
    ).toBeGreaterThan(10);
  });

  it("names every <Toggle> by aria-label, aria-labelledby or a matching <Label htmlFor>", () => {
    const problems = sources.flatMap((file) =>
      unnamedToggles({ file, source: readFileSync(file, "utf8") }),
    );
    expect(problems).toEqual([]);
  });

  it("flags an id without a label and a bare switch", () => {
    const file = path.join(ROOT, "core/demo/src/Demo.tsx");
    const head = 'import { Toggle } from "@checkstack/ui";\n';
    expect(
      unnamedToggles({ file, source: `${head}<Toggle id="x" checked />` }),
    ).toHaveLength(1);
    expect(unnamedToggles({ file, source: `${head}<Toggle checked />` })).toHaveLength(1);
    expect(
      unnamedToggles({
        file,
        source: `${head}<Label htmlFor="x">On</Label><Toggle id="x" checked />`,
      }),
    ).toEqual([]);
  });
});
