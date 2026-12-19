import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: backend code never reads a `VITE_*` variable. Those are frontend
 * BUILD variables; a backend pod usually does not have them, so a fallback
 * silently wins in production. notification-backend built its public OAuth and
 * Backstage sign-in callback URLs from `VITE_API_BASE_URL`, so providers were
 * sent to `http://localhost:3000` (found in the 1.0 browser verification).
 * Read `BASE_URL` for the public origin.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/*-backend/src/**/*.ts",
  "plugins/*-backend/src/**/*.ts",
  "core/backend/src/**/*.ts",
  "core/backend-api/src/**/*.ts",
];
const VITE_ENV = /process\.env(?:\.VITE_|\[\s*["'`]VITE_)/;

describe("backend environment", () => {
  test("no backend reads a VITE_* frontend build variable", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.test\.ts$/.test(file)) continue;
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
        lines.forEach((line, index) => {
          if (VITE_ENV.test(line)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches the original read", () => {
    expect(VITE_ENV.test('process.env.VITE_API_BASE_URL ?? "http://localhost:3000"')).toBe(true);
    expect(VITE_ENV.test('process.env["VITE_API_BASE_URL"]')).toBe(true);
    expect(VITE_ENV.test("process.env.BASE_URL")).toBe(false);
  });
});
