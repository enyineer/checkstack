import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  diffSnapshots,
  findMigratablePackages,
  restoreSnapshot,
  snapshotDirs,
} from "./migrate-generate.logic";

function makePackage({
  root,
  dir,
  name,
  generate,
  withSchema = true,
}: {
  root: string;
  dir: string;
  name: string;
  generate?: string;
  withSchema?: boolean;
}): void {
  const pkgDir = path.join(root, dir);
  mkdirSync(path.join(pkgDir, "drizzle"), { recursive: true });
  mkdirSync(path.join(pkgDir, "src"), { recursive: true });
  if (withSchema) writeFileSync(path.join(pkgDir, "src", "schema.ts"), "");
  writeFileSync(
    path.join(pkgDir, "package.json"),
    JSON.stringify({ name, scripts: generate ? { generate } : {} }),
  );
}

describe("findMigratablePackages", () => {
  it("lists every package with a schema and a drizzle folder and flags a stray generate script", () => {
    const root = mkdtempSync(path.join(tmpdir(), "migrate-generate-"));
    makePackage({ root, dir: "core/a-backend", name: "@x/a", generate: "checkstack-migrate-generate" });
    makePackage({ root, dir: "plugins/b-backend", name: "@x/b", generate: "drizzle-kit generate" });
    makePackage({ root, dir: "core/c-backend", name: "@x/c", withSchema: false });

    const { packages, missingScript } = findMigratablePackages({ root });

    expect(packages.map((pkg) => pkg.dir)).toEqual(["core/a-backend", "plugins/b-backend"]);
    expect(missingScript.map((pkg) => pkg.name)).toEqual(["@x/b"]);
  });

  it("finds every migrations-owning package of this repo on the shared script", () => {
    const { packages, missingScript } = findMigratablePackages({
      root: path.join(import.meta.dir, ".."),
    });
    expect(packages.length).toBeGreaterThan(30);
    expect(missingScript).toEqual([]);
  });
});

describe("dry-run snapshots (uncommitted migration files)", () => {
  function setup() {
    const root = mkdtempSync(path.join(tmpdir(), "dry-run-"));
    mkdirSync(path.join(root, "core/x/drizzle/meta"), { recursive: true });
    writeFileSync(path.join(root, "core/x/drizzle/0000_a.sql"), "CREATE TABLE a;");
    // A NEW, untracked migration: the baseline, not a change.
    writeFileSync(path.join(root, "core/x/drizzle/0001_new.sql"), "ALTER TABLE a;");
    return root;
  }

  it("treats files already on disk as the baseline, whether or not git tracks them", () => {
    const root = setup();
    const before = snapshotDirs({ root, dirs: ["core/x/drizzle"] });
    const after = snapshotDirs({ root, dirs: ["core/x/drizzle"] });
    expect(diffSnapshots({ before, after })).toEqual({ created: [], modified: [], removed: [] });
  });

  it("reports what generating created or changed, and restores the folders exactly", () => {
    const root = setup();
    const before = snapshotDirs({ root, dirs: ["core/x/drizzle"] });
    writeFileSync(path.join(root, "core/x/drizzle/0002_generated.sql"), "ALTER TABLE b;");
    writeFileSync(path.join(root, "core/x/drizzle/0001_new.sql"), "CHANGED");
    const after = snapshotDirs({ root, dirs: ["core/x/drizzle"] });
    expect(diffSnapshots({ before, after })).toEqual({
      created: ["core/x/drizzle/0002_generated.sql"],
      modified: ["core/x/drizzle/0001_new.sql"],
      removed: [],
    });
    restoreSnapshot({ root, before, after });
    const restored = snapshotDirs({ root, dirs: ["core/x/drizzle"] });
    expect(diffSnapshots({ before, after: restored })).toEqual({ created: [], modified: [], removed: [] });
    expect(readFileSync(path.join(root, "core/x/drizzle/0001_new.sql"), "utf8")).toBe("ALTER TABLE a;");
  });
});
