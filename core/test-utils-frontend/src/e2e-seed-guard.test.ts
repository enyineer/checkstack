import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Repo-wide guard for the "beforeAll seeds twice in one worker" bug class.
 *
 * The e2e suite runs `fullyParallel`: Playwright re-runs a describe's
 * `beforeAll` whenever a worker picks up another test of it, while the spec
 * module (and its module-level unique suffix `NS`) is evaluated once per
 * process. A `beforeAll` that creates entities under `NS` therefore fails with
 * "already exists" (HTTP 409) on its second run in the worker (it did, as
 * `catalog.createSystem failed: HTTP 409` in the problem-page layout spec).
 *
 * A spec with a module-level `NS` and a `beforeAll` is safe when it runs
 * `serial` (one worker, one group), closes what it opened in `afterAll`, or
 * wraps the seed in `seedOncePerWorker`. Anything else fails here.
 */
const TESTS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "e2e",
  "tests",
);

function specFiles(): string[] {
  return readdirSync(TESTS_DIR).filter((name) => name.endsWith(".spec.ts"));
}

describe("e2e beforeAll seeds", () => {
  it("finds the specs to check", () => {
    expect(specFiles().length).toBeGreaterThan(20);
  });

  it("never seed under a module-level NS twice in one worker", () => {
    const offenders = specFiles().filter((name) => {
      const source = readFileSync(path.join(TESTS_DIR, name), "utf8");
      const seedsUnderNs =
        /^const NS\s*=/m.test(source) && /test\.beforeAll\(/.test(source);
      if (!seedsUnderNs) return false;
      const safe =
        source.includes('mode: "serial"') ||
        source.includes("test.afterAll(") ||
        source.includes("seedOncePerWorker()");
      return !safe;
    });
    expect(offenders).toEqual([]);
  });
});
