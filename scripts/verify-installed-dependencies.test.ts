import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findMissingDependencies } from "./verify-installed-dependencies";

const ROOT = path.join(import.meta.dir, "..");
const root = mkdtempSync(path.join(tmpdir(), "verify-installed-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write({ dir, manifest }: { dir: string; manifest: object }): void {
  mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, dir, "package.json"), JSON.stringify(manifest));
}

describe("findMissingDependencies", () => {
  it("names a package whose folder is empty, also deep in the tree, and ignores optional ones", () => {
    write({ dir: ".", manifest: { workspaces: ["core/*"] } });
    write({ dir: "core/app", manifest: { dependencies: { orm: "1", ssh: "1" } } });
    write({ dir: "core/app/node_modules/ssh", manifest: { dependencies: { asn: "1", cpu: "1" }, optionalDependencies: { cpu: "1" } } });
    write({ dir: "core/app/node_modules/asn", manifest: {} });
    // What a full disk leaves behind: the folder without its files.
    mkdirSync(path.join(root, "core/app/node_modules/orm"), { recursive: true });
    expect(findMissingDependencies({ root })).toEqual(["orm, needed by core/app"]);

    write({ dir: "core/app/node_modules/orm", manifest: {} });
    expect(findMissingDependencies({ root })).toEqual([]);

    rmSync(path.join(root, "core/app/node_modules/asn"), { recursive: true });
    expect(findMissingDependencies({ root })).toEqual(["asn, needed by core/app/node_modules/ssh"]);
  });
});

describe("the images", () => {
  for (const file of readdirSync(ROOT).filter((name) => /^Dockerfile(\.|$)/.test(name))) {
    it(`${file}: every stage that installs packages checks the result`, () => {
      const stages = readFileSync(path.join(ROOT, file), "utf8").split(/^FROM /m).slice(1);
      const installing = stages.filter((stage) => /^[^#\n]*bun install --frozen-lockfile/m.test(stage));
      expect(installing.length).toBeGreaterThan(0);
      for (const stage of installing) {
        const after = stage.slice(stage.lastIndexOf("bun install --frozen-lockfile"));
        expect(after).toMatch(/^RUN bun (run )?scripts\/verify-installed-dependencies\.ts$/m);
      }
    });
  }
});
