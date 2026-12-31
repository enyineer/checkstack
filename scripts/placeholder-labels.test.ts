/**
 * Guard (final QA, IMS-21 / IMS-30): a record that has no title yet, or a
 * rolled-up row, is never labeled with a bare placeholder word.
 *
 * - Incident and maintenance frontends never print "Untitled" for a missing
 *   title; they say what is missing ("no title yet") or leave the title out.
 * - The health status frame's rollup row is named after the system
 *   ("Checkout API (overall)") or "Overall status", never the bare word
 *   "System", which reads as a column header next to the check names.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated" || entry === ".tsbuild") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

describe("placeholder labels", () => {
  it("incident and maintenance frontends never print 'Untitled'", () => {
    const offenders = ["core/incident-frontend/src", "core/maintenance-frontend/src"]
      .flatMap((dir) => listSources(path.join(ROOT, dir)))
      .filter((file) => /untitled/i.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it("the health status rollup row is not labeled with the bare word System", () => {
    const source = readFileSync(
      path.join(ROOT, "core/healthcheck-common/src/health-status-frame.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/check:\s*"System"/);
  });
});
