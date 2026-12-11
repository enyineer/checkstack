import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard for one bug class: the shell renders before the auth plugin
 * registers, so the AccessApi starts as the host's hook-free stub (App.tsx)
 * and is then swapped for the real one, which calls hooks. A shell component
 * that calls an AccessApi hook method without remounting on that swap changes
 * its hook order and crashes the whole shell (RouteGuard on a deep link, Home
 * on a fresh install). Such a component must be keyed on the AccessApi
 * instance (`useAccessApiKey()` / `accessApiKeyFor()`, see RightPanel.tsx).
 */
const SRC = path.resolve(import.meta.dir, "..");

/** A call of an AccessApi hook method: `useApi(accessApiRef).useX(` or `accessApi.useX(`. */
const ACCESS_API_HOOK_CALL = /(?:useApi\(accessApiRef\)|\baccessApi)\s*\.\s*use[A-Z]\w*\s*\(/;
const KEYED = /\b(?:useAccessApiKey|accessApiKeyFor)\s*\(/;

function unkeyedFiles(): string[] {
  const offenders: string[] = [];
  for (const rel of new Glob("**/*.{ts,tsx}").scanSync({ cwd: SRC })) {
    if (/\.test\.tsx?$/.test(rel)) continue;
    const source = fs.readFileSync(path.join(SRC, rel), "utf8");
    if (ACCESS_API_HOOK_CALL.test(source) && !KEYED.test(source)) {
      offenders.push(rel);
    }
  }
  return offenders.toSorted();
}

describe("shell components survive the AccessApi swap", () => {
  it("the patterns match the known shapes", () => {
    expect(ACCESS_API_HOOK_CALL.test("useApi(accessApiRef).useGatePrincipal()")).toBe(true);
    expect(ACCESS_API_HOOK_CALL.test("accessApi.useGateAccess(gate)")).toBe(true);
    expect(ACCESS_API_HOOK_CALL.test("useGatePrincipal()")).toBe(false);
    expect(KEYED.test("const key = useAccessApiKey();")).toBe(true);
  });

  it("every file calling an AccessApi hook remounts on the swap", () => {
    expect(unkeyedFiles()).toEqual([]);
  });
});
