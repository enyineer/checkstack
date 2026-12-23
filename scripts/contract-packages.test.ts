/**
 * Guard: a plugin's backend contract lives in a contract package.
 *
 * A plugin must never depend on another plugin's RUNTIME (`*-backend`) to reach
 * an extension point, a service ref or a type: a runtime package can change
 * freely, a contract package (`*-backend-api`, `*-common`, `backend-api`) is
 * what 1.0 freezes. So no `*-backend` package exports an extension point or a
 * service ref, and no package under `plugins/` depends on a `*-backend`.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const ROOT = path.join(import.meta.dir, "..");
const RUNTIME_PACKAGE = /^(core|plugins)\/(?:[a-z0-9-]+-)?backend\//;
const CONTRACT_EXPORT =
  /export\s+const\s+(\w+)[^=]*=\s*create(?:Host|SingleOwner)?(?:ServiceRef|ExtensionPoint)\b/g;
/** A runtime package in an import: `@checkstack/integration-backend` (test helpers are no runtime). */
const RUNTIME_IMPORT = /from\s+"(@checkstack\/(?!test-utils-)[a-z0-9-]+-backend)(?:\/[^"]*)?"/g;
const isTest = (file: string): boolean =>
  /\.test\.tsx?$|generated|node_modules|\.tsbuild|\/dist\//.test(file);

export function contractExports({ source }: { source: string }): string[] {
  return [...source.matchAll(CONTRACT_EXPORT)].map((match) => match[1] ?? "");
}

export function runtimeImports({ source }: { source: string }): string[] {
  return [...source.matchAll(RUNTIME_IMPORT)].map((match) => match[1] ?? "");
}

describe("guard: contracts live in contract packages", () => {
  it("sees a contract export and a runtime import", () => {
    expect(
      contractExports({
        source: 'export const fooRef = createServiceRef<Foo>("a.foo");\nexport const p: X =\n  createExtensionPoint<P>({});',
      }),
    ).toEqual(["fooRef", "p"]);
    expect(
      runtimeImports({
        source:
          'import { a } from "@checkstack/integration-backend";\nimport { b } from "@checkstack/integration-backend-api";\nimport { c } from "@checkstack/test-utils-backend";',
      }),
    ).toEqual(["@checkstack/integration-backend"]);
  });

  it("no runtime package exports an extension point or a service ref", () => {
    const bad: string[] = [];
    for (const file of new Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: ROOT })) {
      if (isTest(file) || !RUNTIME_PACKAGE.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const name of contractExports({ source })) bad.push(`${file}: ${name}`);
    }
    expect(bad).toEqual([]);
  });

  it("no plugin depends on a runtime package", () => {
    const bad: string[] = [];
    let plugins = 0;
    for (const file of new Glob("plugins/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })) {
      if (isTest(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const name of runtimeImports({ source })) bad.push(`${file}: imports ${name}`);
    }
    const Manifest = z.object({ dependencies: z.record(z.string(), z.string()).optional() });
    for (const file of new Glob("plugins/*/package.json").scanSync({ cwd: ROOT })) {
      plugins += 1;
      const manifest = Manifest.parse(JSON.parse(readFileSync(path.join(ROOT, file), "utf8")));
      for (const name of Object.keys(manifest.dependencies ?? {})) {
        if (/^@checkstack\/(?!test-utils-)[a-z0-9-]+-backend$/.test(name)) {
          bad.push(`${file}: depends on ${name}`);
        }
      }
    }
    expect(plugins).toBeGreaterThan(50);
    expect(existsSync(path.join(ROOT, "core/integration-backend-api/package.json"))).toBe(true);
    expect(bad).toEqual([]);
  });
});
