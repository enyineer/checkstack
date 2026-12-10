import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findMigratablePackages } from "./migrate-generate.logic";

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
