/**
 * Guard: never `String(...)` a value that can be missing.
 *
 * `String(config[field])` of a field the user never filled is the literal
 * "undefined", and `String(attr?.x)` of a null attribute is "null". Both are
 * truthy strings, so every later `if (!value)` check passes and the garbage
 * reaches the outside world: notification-backend's `resolveContact` sent
 * alerts to the contact "undefined", and SAML sign-in could take "null" as an
 * email. Narrow the value first (`typeof x === "string"`, a usable-value
 * helper) or give `String` an explicit fallback (`?? ""`, `|| ""`).
 *
 * Flagged: `String(` whose argument contains an index access (`a[b]`) or an
 * optional chain (`a?.b`) without a `??` / `||` fallback.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * Hits that are deliberate, keyed `<file>: <String call, whitespace collapsed>`.
 * Only diagnostics belong here: text whose whole point is to print the bad
 * value, "undefined" included.
 */
const ALLOWED: ReadonlyMap<string, string> = new Map([
  [
    "core/automation-backend/src/dispatch/engine.ts: String( resumeRemainder[0], )",
    "'Resume path corrupt' error messages print the unexpected segment as-is",
  ],
  [
    "core/automation-backend/src/dispatch/engine.ts: String( resumeRemainder[2], )",
    "'Resume path corrupt' error messages print the unexpected segment as-is",
  ],
]);
const STRING_CALL = /\bString\(([^()]*)\)/g;

/** The `String(...)` arguments in `source` that can stringify a missing value. */
export function findStringifiedNullish({ source }: { source: string }): string[] {
  const hits: string[] = [];
  for (const match of source.matchAll(STRING_CALL)) {
    const argument = match[1] ?? "";
    const mayBeMissing = argument.includes("[") || argument.includes("?.");
    const hasFallback = argument.includes("??") || argument.includes("||");
    if (mayBeMissing && !hasFallback) hits.push(match[0]);
  }
  return hits;
}

describe("no String() of a possibly-missing value", () => {
  it("finds none in core or plugin sources", () => {
    const offenders: string[] = [];
    for (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({
      cwd: ROOT,
    })) {
      if (/\.test\.tsx?$/.test(file) || file.includes("/generated/")) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const hit of findStringifiedNullish({ source })) {
        const key = `${file}: ${hit.replaceAll(/\s+/g, " ")}`;
        if (!ALLOWED.has(key)) offenders.push(key);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(
      findStringifiedNullish({ source: "return String(prefs.userConfig[field]);" }),
    ).toEqual(["String(prefs.userConfig[field])"]);
    expect(findStringifiedNullish({ source: "String(attr?.value)" })).toEqual([
      "String(attr?.value)",
    ]);
    expect(findStringifiedNullish({ source: 'String(row[0] ?? "")' })).toEqual([]);
    expect(findStringifiedNullish({ source: 'String(a[0] || "")' })).toEqual([]);
    expect(findStringifiedNullish({ source: "String(count)" })).toEqual([]);
  });
});
