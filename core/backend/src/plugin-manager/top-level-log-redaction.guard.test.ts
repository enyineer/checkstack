import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard: a top-level mount that carries a secret in its URL (a push-check token
 * at `/api/push/<token>`) must never reach a log line. The access-log
 * middleware logs the request path ONLY through `redactTopLevelPath`; this pins
 * that, so a refactor of the logging cannot start writing raw tokens.
 */
const source = readFileSync(join(import.meta.dir, "..", "index.ts"), "utf8");

describe("request logging of top-level mounts", () => {
  test("the access-log middleware redacts the path before logging it", () => {
    const start = source.indexOf('app.use("*", async (c, next) => {\n  const start = performance.now();');
    expect(start).toBeGreaterThan(-1);
    const block = source.slice(start, source.indexOf("\n});", start));
    expect(block).toContain("redactTopLevelPath({ pathname: c.req.path })");
    // No log call in the middleware reads the raw path.
    expect(block).not.toMatch(/rootLogger\.\w+\([^)]*c\.req\.path/);
    expect(block).not.toMatch(/rootLogger\.\w+\([^)]*req\.url/);
  });
});
