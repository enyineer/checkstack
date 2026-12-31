import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Guard: `x-uncaptured` keeps a result field out of the run capture, but only
 * `x-ephemeral` keeps it out of the STORED run. A field that is uncaptured and
 * not ephemeral would be written raw into the run row (a flow's raw per-step
 * responses, bodies and all), so every `x-uncaptured` must sit next to an
 * `x-ephemeral: true` in the same field declaration.
 */

const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

function sources(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...sources(full));
    } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      files.push(full);
    }
  }
  return files;
}

describe("x-uncaptured result fields", () => {
  it("are always x-ephemeral, so they are never stored on the run", () => {
    const offenders: string[] = [];
    for (const root of ["core", "plugins"]) {
      for (const file of sources(join(REPO_ROOT, root))) {
        const lines = readFileSync(file, "utf8").split("\n");
        lines.forEach((line, index) => {
          if (!line.includes('"x-uncaptured": true')) return;
          const declaration = lines.slice(Math.max(0, index - 4), index + 5).join("\n");
          if (!declaration.includes('"x-ephemeral": true')) {
            offenders.push(`${relative(REPO_ROOT, file)}:${index + 1}`);
          }
        });
      }
    }
    expect(offenders).toEqual([]);
  });
});
