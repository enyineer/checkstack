import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Every usage example in the generated extension catalog imports its slot or
 * extension point from the owning package. That import must exist: a symbol a
 * plugin cannot import is an extension point nobody can use. Checked against
 * the packages' committed `exports-snapshot.json` (the same data
 * `checkstack-scripts compat` reads).
 */
const ROOT = path.join(import.meta.dir, "..");
const CATALOG_DIR = path.join(
  ROOT,
  "docs/src/content/docs/developer-guide/reference/extension-catalog",
);

function loadSnapshots(): Map<string, Record<string, Record<string, string>>> {
  const snapshots = new Map<string, Record<string, Record<string, string>>>();
  for (const top of ["core", "plugins"]) {
    for (const name of fs.readdirSync(path.join(ROOT, top))) {
      const file = path.join(ROOT, top, name, "exports-snapshot.json");
      if (!fs.existsSync(file)) continue;
      const snapshot = JSON.parse(fs.readFileSync(file, "utf8")) as {
        package: string;
        entryPoints: Record<string, Record<string, string>>;
      };
      snapshots.set(snapshot.package, snapshot.entryPoints);
    }
  }
  return snapshots;
}

function catalogImports(): { file: string; name: string; specifier: string }[] {
  return fs.readdirSync(CATALOG_DIR).flatMap((file) => {
    const text = fs.readFileSync(path.join(CATALOG_DIR, file), "utf8");
    return [...text.matchAll(/^import (?:type )?\{ ([^}]+) \} from "([^"]+)";/gm)].flatMap(
      ([, names = "", specifier = ""]) =>
        names
          .split(",")
          .map((n) => n.trim().replace(/^type /, ""))
          .map((name) => ({ file, name, specifier })),
    );
  });
}

describe("extension catalog", () => {
  it("imports every example symbol from a package that exports it", () => {
    const snapshots = loadSnapshots();
    const imports = catalogImports();
    expect(imports.length).toBeGreaterThan(0);
    const missing = imports
      .filter(({ name, specifier }) => {
        const packageName = specifier.split("/").slice(0, 2).join("/");
        const entry = snapshots.get(packageName)?.[`.${specifier.slice(packageName.length)}`];
        return !entry || !(name in entry);
      })
      .map(({ file, name, specifier }) => `${file}: ${name} from ${specifier}`);
    expect(missing).toEqual([]);
  });
});
