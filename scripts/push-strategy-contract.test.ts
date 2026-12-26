import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a strategy that declares `execution: "push"` is complete. The platform
 * never calls its `createClient`, so it must implement the two things that
 * replace it - `createObservationClient` (the client collectors read the
 * received call from) and `loadLastObservation` ("Test now") - and its package
 * must not be flagged `satellite: true` (a satellite has nothing to probe).
 */

const ROOT = join(import.meta.dir, "..");

async function pushStrategySources(): Promise<string[]> {
  const found: string[] = [];
  for (const root of ["core", "plugins"]) {
    for await (const file of new Glob(`${root}/*/src/**/*.ts`).scan(ROOT)) {
      if (/\.test\.ts$|\.it\.test\.ts$|\.d\.ts$/.test(file)) continue;
      if (/execution:\s*"push"\s+as\s+const|execution:\s*"push"\s*[,}]/.test(readFileSync(join(ROOT, file), "utf8"))) {
        found.push(file);
      }
    }
  }
  return found;
}

describe("push strategy contract", () => {
  test("there is at least the built-in push strategy", async () => {
    const sources = await pushStrategySources();
    expect(sources.some((file) => file.startsWith("plugins/healthcheck-push-backend/"))).toBe(true);
  });

  test("every push strategy implements the observation hooks and is not a satellite plugin", async () => {
    for (const file of await pushStrategySources()) {
      // The platform's own capability type mentions the literal; skip it.
      if (file.startsWith("core/healthcheck-backend-api/")) continue;
      const source = readFileSync(join(ROOT, file), "utf8");
      expect(source, `${file} needs createObservationClient`).toContain("createObservationClient");
      expect(source, `${file} needs loadLastObservation`).toContain("loadLastObservation");

      let dir = dirname(join(ROOT, file));
      while (!existsSync(join(dir, "package.json"))) dir = dirname(dir);
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        checkstack?: { satellite?: boolean };
      };
      expect(pkg.checkstack?.satellite, `${relative(ROOT, dir)} must not be a satellite plugin`).not.toBe(true);
    }
  });
});
