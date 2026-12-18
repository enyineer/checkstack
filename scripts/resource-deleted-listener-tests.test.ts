import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { Glob } from "bun";

/**
 * Guard: every package that SUBSCRIBES to `coreHooks.resourceDeleted` has a
 * unit test for its listener.
 *
 * The hook is delivered at-least-once in work-queue mode, and the listener
 * decides what to delete, so three behaviours must be pinned per consumer:
 * matching ids remove exactly their rows, a resource type the consumer does not
 * handle changes nothing (domain consumers), and a repeated delivery is a
 * no-op. Such a test file must reference `resourceDeleted` and `idempotent`.
 *
 * Subscribers are DERIVED by scanning `core/` and `plugins/` source (never a
 * hardcoded list), so a new consumer cannot ship without a test. Emitters
 * (`emitHook({ hook: coreHooks.resourceDeleted ... })`) are not subscribers.
 */

const ROOT = join(import.meta.dir, "..");

const SUBSCRIPTION = /\b(?:onHook|subscribe)\(\s*\{\s*hook:\s*coreHooks\.resourceDeleted\b/;

/** True when the source contains a subscription (not an emission) to the hook. */
export function subscribesToResourceDeleted({ source }: { source: string }): boolean {
  return SUBSCRIPTION.test(source);
}

/** True when the source is a unit-test file covering a resourceDeleted listener. */
export function coversResourceDeletedListener({ source }: { source: string }): boolean {
  return source.includes("resourceDeleted") && /idempotent/i.test(source);
}

function listFiles({ pattern }: { pattern: string }): string[] {
  return [...new Glob(pattern).scanSync({ cwd: ROOT })].filter(
    (file) => !file.includes("node_modules") && !file.includes(".tsbuild"),
  );
}

/** Package directory (`core/foo-backend`) of a workspace-relative file path. */
function packageOf({ file }: { file: string }): string {
  const [area, name] = file.split("/");
  return `${area}/${name}`;
}

const SOURCES = [
  ...listFiles({ pattern: "core/*/src/**/*.ts" }),
  ...listFiles({ pattern: "plugins/*/src/**/*.ts" }),
];
const isTest = (file: string) => /\.test\.ts$/.test(file);

const SUBSCRIBERS = [
  ...new Set(
    SOURCES.filter(
      (file) =>
        !isTest(file) &&
        subscribesToResourceDeleted({ source: readFileSync(join(ROOT, file), "utf8") }),
    ).map((file) => packageOf({ file })),
  ),
].sort();

describe("resourceDeleted subscribers are tested", () => {
  test("the scan finds the subscribers (guards the guard)", () => {
    expect(SUBSCRIBERS.length).toBeGreaterThan(0);
  });

  test("detector separates subscriptions from emissions", () => {
    expect(
      subscribesToResourceDeleted({
        source: "onHook({\n  hook: coreHooks.resourceDeleted,\n  listener,\n})",
      }),
    ).toBe(true);
    expect(
      subscribesToResourceDeleted({
        source: "await emitHook({ hook: coreHooks.resourceDeleted, payload })",
      }),
    ).toBe(false);
  });

  for (const pkg of SUBSCRIBERS) {
    test(`${pkg} has a unit test for its resourceDeleted listener`, () => {
      const tests = SOURCES.filter(
        (file) =>
          packageOf({ file }) === pkg && isTest(file) && !/\.it\.test\.ts$/.test(file),
      ).filter((file) =>
        coversResourceDeletedListener({ source: readFileSync(join(ROOT, file), "utf8") }),
      );
      expect(
        tests.map((file) => relative(dirname(join(ROOT, pkg)), join(ROOT, file))),
      ).not.toEqual([]);
    });
  }
});
