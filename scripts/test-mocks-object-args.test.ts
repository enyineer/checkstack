import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard: a test mock of a core service method that takes ONE object argument
 * must not be written with positional parameters.
 *
 * Test harnesses usually cast service mocks `as never`, so the compiler never
 * checks them against the real interface. When a method moved from positional
 * to object arguments (e.g. `rpc.registerHttpHandler({ handler, path })`), a
 * stale `(handler, path) => ...` mock kept compiling and silently received the
 * whole object as its first parameter: the LDAP and SAML integration tests then
 * never captured their login handlers and failed only in CI's protocol lane.
 *
 * This walks the methods `@checkstack/backend-api` declares with a single object
 * parameter and fails on any test file mocking one of them with two or more
 * positional parameters.
 */
const ROOT = path.join(import.meta.dir, "..");
const API_SRC = path.join(ROOT, "core/backend-api/src");

/** Method names declared as `name(args: { ... })` / `name({ ... }: ...)`. */
function objectArgMethods(): Set<string> {
  const names = new Set<string>();
  const declaration = /^\s+(?:async\s+)?([a-zA-Z_$][\w$]*)\??\s*(?:<[^>]*>)?\(\s*(?:[a-zA-Z_$][\w$]*\s*:\s*\{|\{)/gm;
  for (const file of new Glob("**/*.ts").scanSync({ cwd: API_SRC })) {
    if (file.endsWith(".test.ts")) continue;
    const source = readFileSync(path.join(API_SRC, file), "utf8");
    for (const match of source.matchAll(declaration)) {
      const name = match[1]!;
      // Short generic names (get, set, emit, ...) also exist with other
      // shapes elsewhere; only distinctive names are checked.
      if (name.length >= 10 && name !== "constructor") names.add(name);
    }
  }
  return names;
}

function testFiles(): string[] {
  const files: string[] = [];
  for (const pattern of ["core/**/*.test.ts", "plugins/**/*.test.ts", "core/**/*.test.tsx", "plugins/**/*.test.tsx"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (file.includes("node_modules") || file.includes("/.tsbuild/")) continue;
      files.push(file);
    }
  }
  return files;
}

export function findPositionalMocks({
  source,
  methods,
}: {
  source: string;
  methods: Set<string>;
}): string[] {
  const hits: string[] = [];
  // Comments describe calls in prose ("hasAnyTypeGrant(type, action)"); only
  // code is checked.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  // `name: (a, b) =>`, `name: async (a: T, b?: U) =>`, `name(a, b) {`
  const mock = /\b([a-zA-Z_$][\w$]*)\s*(?::\s*(?:async\s*)?\(|\()\s*([a-zA-Z_$][\w$]*)\s*\??\s*(?::[^,(){}]*)?,\s*[a-zA-Z_$]/g;
  for (const match of code.matchAll(mock)) {
    if (methods.has(match[1]!)) hits.push(match[1]!);
  }
  return hits;
}

describe("test mocks of object-argument service methods", () => {
  const methods = objectArgMethods();

  it("finds the object-argument methods of backend-api", () => {
    expect(methods.has("registerHttpHandler")).toBe(true);
  });

  it("detects a positional mock", () => {
    const source = `registerHttpHandler: (h: Handler, path?: string) => {}`;
    expect(findPositionalMocks({ source, methods })).toEqual(["registerHttpHandler"]);
    expect(
      findPositionalMocks({
        source: `registerHttpHandler: ({ handler, path }: { handler: Handler; path?: string }) => {}`,
        methods,
      }),
    ).toEqual([]);
  });

  it("no test mocks an object-argument method with positional parameters", () => {
    const offenders: string[] = [];
    for (const file of testFiles()) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const name of findPositionalMocks({ source, methods })) {
        offenders.push(`${file}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
