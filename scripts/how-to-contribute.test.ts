import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The hand-written index "How to contribute X" names every slot and extension
 * point once, with its export and the package that exports it. The generated
 * catalog is what the code defines.
 */
const root = path.resolve(import.meta.dir, "..");
const reference = path.join(root, "docs/src/content/docs/developer-guide/reference");

interface Definition {
  id: string;
  name: string;
  packageName: string;
}

const catalog: Definition[] = readdirSync(path.join(reference, "extension-catalog"))
  .flatMap((file) =>
    readFileSync(path.join(reference, "extension-catalog", file), "utf8").split(/^### /m).slice(1),
  )
  .flatMap((section) => {
    const id = /^`([^`]+)`/.exec(section)?.[1];
    const found = [...section.matchAll(/^import \{ (\w+(?:Slot|ExtensionPoint)) \} from "([^"]+)";/gm)][0];
    return id && found ? [{ id, name: found[1], packageName: found[2] }] : [];
  });

const rows = readFileSync(path.join(reference, "how-to-contribute.md"), "utf8")
  .split("\n")
  .filter((line) => line.startsWith("| ") && !/^\| (?:-|Contribute )/.test(line));

describe("how-to-contribute.md", () => {
  it("reads the catalog and the index", () => {
    expect(catalog.length).toBeGreaterThan(130);
    expect(rows.length).toBeGreaterThan(70);
  });

  it("has one row for every slot and extension point, with its export and package", () => {
    const wrong = catalog.filter(({ id, name, packageName }) => {
      const found = rows.filter((row) => row.includes(`\`${id}\` (\`${name}\`)`));
      return found.length !== 1 || !found[0].includes(`\`${packageName}\``);
    });
    expect(wrong).toEqual([]);
  });

  it("names nothing that does not exist", () => {
    const known = new Set(catalog.map(({ id }) => id));
    const named = rows.flatMap((row) => [...row.matchAll(/`([^`]+)` \(`\w+(?:Slot|ExtensionPoint)`\)/g)].map((m) => m[1]));
    expect(named.filter((id) => !known.has(id))).toEqual([]);
  });
});
