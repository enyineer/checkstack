/**
 * Guard: a procedure's gate is resolved without try/catch.
 *
 * `resolveProcedureGate` used to THROW for a procedure with no access rule. The
 * persona test API swallowed that with try/catch while the real access API did
 * not, so unit tests passed while rc.5 crashed the system Checks tab and the
 * guest Home ("procedure declares no access rule to gate on"). The rule-less
 * case is now a typed variant (`kind: "noRule"`) every caller must narrow, so a
 * try/catch around the resolver is never needed and would hide a divergence.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";

const ROOT = new URL("..", import.meta.url).pathname;
const RESOLVERS = /\b(resolveProcedureGate|resolveCallGate)\s*\(/;

function offenders(): string[] {
  const found: string[] = [];
  for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      const source = readFileSync(`${ROOT}${file}`, "utf8");
      if (!RESOLVERS.test(source)) continue;
      // A `try {` whose block reaches a resolver call before its `catch`.
      for (const match of source.matchAll(/try\s*\{([\s\S]*?)\}\s*catch/g)) {
        if (RESOLVERS.test(match[1] ?? "")) found.push(file);
      }
    }
  }
  return [...new Set(found)].toSorted();
}

describe("gate resolution is never wrapped in try/catch", () => {
  it("has no try/catch around resolveProcedureGate / resolveCallGate", () => {
    expect(offenders()).toEqual([]);
  });

  it("detects the pattern", () => {
    const sample = "try {\n  gate = resolveCallGate({ procedure });\n} catch {\n  x();\n}";
    expect([...sample.matchAll(/try\s*\{([\s\S]*?)\}\s*catch/g)].some((m) => RESOLVERS.test(m[1] ?? ""))).toBe(true);
  });
});
