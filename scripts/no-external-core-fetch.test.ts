/**
 * Guard: no backend sends a request to the public internet through
 * `coreServices.fetch`.
 *
 * `coreServices.fetch` is the INTERNAL, service-to-service fetch: it adds the
 * internal service JWT `Authorization` header. Sending that header to a
 * third-party endpoint leaks a service credential (exactly what the usage
 * report did). A call to a public URL must go through `createExternalFetch`
 * (or an equivalent), which adds no Checkstack auth header and applies the
 * configured egress proxy.
 *
 * The check is deliberately simple and precise: a backend source file that
 * references `coreServices.fetch` / `fetch.fetch(` AND also names an external
 * URL (`https://`) or an endpoint environment variable is flagged. The service
 * provider itself and generated files are excluded.
 *
 * Run: `bun run test scripts/no-external-core-fetch.test.ts`
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";

const SCAN_GLOBS = ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"];

/** The provider that DEFINES `coreServices.fetch`, plus generated/test infra. */
const EXCLUDED = new Set([
  "core/backend/src/plugin-manager/core-services.ts",
  "core/backend/src/test-preload.ts",
]);

function isExcluded(file: string): boolean {
  return (
    EXCLUDED.has(file) ||
    file.includes("/generated/") ||
    /\.(test|it\.test|stories)\.tsx?$/.test(file)
  );
}

/** Remove line and block comments so a doc URL does not count as a call. */
function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

const USES_CORE_FETCH = /coreServices\.fetch\b|fetch\.fetch\s*\(/;
const NAMES_EXTERNAL = /https:\/\//;
const NAMES_ENDPOINT_ENV = /\b[A-Z][A-Z0-9_]*ENDPOINT\b/;

describe("no backend uses coreServices.fetch for a public URL", () => {
  it("flags none", async () => {
    const files: string[] = [];
    for (const pattern of SCAN_GLOBS) {
      for await (const file of new Glob(pattern).scan(".")) {
        if (!isExcluded(file)) files.push(file);
      }
    }

    const offenders: string[] = [];
    for (const file of files) {
      const source = stripComments(readFileSync(file, "utf8"));
      if (!USES_CORE_FETCH.test(source)) continue;
      if (NAMES_EXTERNAL.test(source) || NAMES_ENDPOINT_ENV.test(source)) {
        offenders.push(file);
      }
    }

    expect(offenders).toEqual([]);
  });
});
