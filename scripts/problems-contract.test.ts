import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guards for the 1.0 problems contract (WP5a). Each one pins a bug class the
 * extensibility audit found, so it cannot come back:
 *
 * - every problems extension point has the ONE verb `register` (the old point
 *   had four verbs plus a `provideSystemDeletions` seam);
 * - nothing re-adds an ad-hoc system-deletion seam (the catalog's durable
 *   `catalog.system.deleted` hook is the only way);
 * - plugin code depends on `@checkstack/problems-backend-api`, never on the
 *   implementation package, except its `/testing` harness;
 * - kinds are declared with object arguments and versioned key/evidence.
 */
const ROOT = join(import.meta.dir, "..");

function sourceFiles(): string[] {
  const files: string[] = [];
  for (const pattern of [
    "core/*/src/**/*.{ts,tsx}",
    "plugins/*/src/**/*.{ts,tsx}",
  ]) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (file.includes("node_modules") || file.includes("/generated/"))
        continue;
      files.push(file);
    }
  }
  return files;
}
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const isTest = (file: string) => /\.(it\.)?test\.tsx?$/.test(file);

describe("problems contract", () => {
  test("every problems extension point exposes exactly one verb: register", () => {
    const source = read("core/problems-backend-api/src/extension-points.ts");
    const interfaces = [
      ...source.matchAll(
        /export interface (Problem\w+ExtensionPoint) \{([\s\S]*?)\n\}/g,
      ),
    ];
    expect(interfaces.length).toBeGreaterThanOrEqual(3);
    for (const [, name, body] of interfaces) {
      // Method names at the top level of the interface body.
      const methods = [...body!.matchAll(/^ {2}([a-zA-Z]+)[<(]/gm)].map(
        (m) => m[1],
      );
      expect({ name, methods }).toEqual({ name, methods: ["register"] });
    }
  });

  test("no ad-hoc system-deletion seam: `provideSystemDeletions` / `addSystemDeletions` do not exist", () => {
    const offenders = sourceFiles().filter(
      (file) =>
        !file.startsWith("scripts/") &&
        /\b(provide|add)SystemDeletions\b/.test(read(file)),
    );
    expect(offenders).toEqual([]);
  });

  test("production code imports the problems contract from problems-backend-api, not problems-backend", () => {
    const offenders = sourceFiles().filter((file) => {
      if (file.startsWith("core/problems-backend/")) return false;
      if (isTest(file)) return false;
      return /from "@checkstack\/problems-backend(\/testing)?"/.test(
        read(file),
      );
    });
    expect(offenders).toEqual([]);
  });

  test("defineProblemKind takes one object with `plugin`, and a Versioned key and evidence", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      const source = read(file);
      if (file.endsWith("problems-common/src/kind.ts")) continue;
      for (const match of source.matchAll(
        /defineProblemKind\(\s*([^{\s][^\n]*)/g,
      )) {
        offenders.push(`${file}: positional argument ${match[1]}`);
      }
      for (const match of source.matchAll(/defineProblemKind\(\{\s*\n/g)) {
        // Tests may pass a prebuilt Versioned; production kinds declare it inline.
        if (isTest(file)) continue;
        const rest = source.slice(match.index!, match.index! + 1500);
        if (!/plugin:/.test(rest)) offenders.push(`${file}: missing plugin:`);
        if (
          !/\bkey:\s*new Versioned\(/.test(rest) ||
          !/\bevidence:\s*new Versioned\(/.test(rest)
        ) {
          offenders.push(`${file}: key/evidence not Versioned`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
