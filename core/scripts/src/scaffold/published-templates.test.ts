import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TEMPLATES_DIR } from "./scaffold-plugin";

/**
 * The scaffolder runs from the PUBLISHED package. npm and Bun silently leave
 * some file names out of a tarball (`.gitignore`, `.npmrc`, `bunfig.toml`), so
 * a template file with such a name exists here, passes every test that reads
 * the source tree, and is missing for everybody else. This compares the packed
 * file list with the tree.
 */
const PACKAGE_DIR = path.resolve(import.meta.dirname, "../..");

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory()
      ? filesUnder(full)
      : [path.relative(PACKAGE_DIR, full).replaceAll("\\", "/")];
  });
}

describe("the published templates", () => {
  it("hold every template file", () => {
    const pack = spawnSync("bun", ["pm", "pack", "--dry-run"], {
      cwd: PACKAGE_DIR,
      encoding: "utf8",
    });
    expect(pack.status, pack.stderr).toBe(0);
    const packed = new Set(
      [...pack.stdout.matchAll(/^packed \S+ (.+)$/gm)].map((match) => match[1]!),
    );
    const templates = filesUnder(TEMPLATES_DIR);
    expect(templates.length).toBeGreaterThan(80);
    expect(templates.filter((file) => !packed.has(file))).toEqual([]);
  });
});
