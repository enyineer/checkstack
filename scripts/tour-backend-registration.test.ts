/**
 * Guard: every welcome-tour contribution a frontend shows is ALSO registered on
 * the backend tour registry (`tourChapterExtensionPoint`, or tips-backend's own
 * registry for packages that cannot import it).
 *
 * The bug class (UX critic M3): the Problems chapter was contributed only by
 * its frontend. The tour baseline writes a progress row per chapter the BACKEND
 * knows, so a brand-new admin who answered the welcome card was immediately
 * prompted "New for you: Problems - New", on an install where everything is
 * new. The assistant's chapter had the same gap.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const ROOTS = ["core", "plugins"];

function listFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listFiles(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

function packageDirs({ suffix }: { suffix: string }): string[] {
  return ROOTS.flatMap((root) =>
    readdirSync(path.join(ROOT, root))
      .filter((name) => name.endsWith(suffix))
      .map((name) => path.join(ROOT, root, name, "src"))
      .filter((dir) => {
        try {
          return statSync(dir).isDirectory();
        } catch {
          return false;
        }
      }),
  );
}

/** `export const fooTourContribution = defineTourContribution(` in every `*-common`. */
function exportedContributions(): Array<{ name: string; file: string }> {
  const found: Array<{ name: string; file: string }> = [];
  for (const dir of packageDirs({ suffix: "-common" })) {
    for (const file of listFiles(dir)) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(
        /export const (\w+TourContribution)\s*=\s*defineTourContribution\(/g,
      )) {
        found.push({ name: match[1], file: path.relative(ROOT, file) });
      }
    }
  }
  return found;
}

describe("tour contributions are registered on the backend", () => {
  const contributions = exportedContributions();
  const backendSource = packageDirs({ suffix: "-backend" })
    .flatMap((dir) => listFiles(dir))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");

  it("finds the contributions", () => {
    expect(contributions.length).toBeGreaterThan(10);
  });

  for (const { name, file } of contributions) {
    it(`${name} (${file}) is registered by a backend`, () => {
      expect(
        new RegExp(String.raw`\.register\(\s*${name}\s*\)|contribution:\s*${name}\b`).test(backendSource),
      ).toBe(true);
    });
  }
});
