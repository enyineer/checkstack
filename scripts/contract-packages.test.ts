/**
 * Guard: a plugin's backend contract lives in a contract package.
 *
 * A plugin must never depend on another plugin's RUNTIME (`*-backend`) to reach
 * an extension point, a service ref or a type: a runtime package can change
 * freely, a contract package (`*-backend-api`, `*-common`, `backend-api`) is
 * what 1.0 freezes. So no `*-backend` package exports an extension point or a
 * service ref, and no package under `plugins/` depends on a `*-backend`.
 *
 * What only the platform wires (a point with one contributor) is in the `./host`
 * entry of its contract package, which no plugin imports. And a name has one
 * home: a contract package does not pass on what another package exports, or an
 * editor offers the same import twice.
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

/** A contract package: what plugin authors compile against. */
const CONTRACT_PACKAGE =
  /^core\/(?:[a-z0-9-]+-(?:common|backend-api|frontend-api)|common|backend-api|frontend-api|queue-api|cache-api)\//;

/** Workspace packages a source passes on: `export { x } from "@checkstack/y"`. */
export function passedOnPackages({ source }: { source: string }): string[] {
  return [
    ...source.matchAll(
      /export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*from\s+"(@checkstack\/[^"]+)"/g,
    ),
  ].map((match) => match[1] ?? "");
}

describe("guard: contracts live in contract packages", () => {
  it("sees a contract export and a runtime import", () => {
    expect(
      contractExports({
        source: 'export const fooRef = createServiceRef<Foo>({ plugin, id: "foo" });\nexport const p: X =\n  createExtensionPoint<P>({});',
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

  it("a point with one contributor is offered by a ./host entry only", () => {
    const bad: string[] = [];
    let points = 0;
    for (const file of new Glob("core/*/src/**/*.ts").scanSync({ cwd: ROOT })) {
      if (isTest(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const match of source.matchAll(
        /export\s+const\s+(\w+)[^=]*=\s*createSingleOwnerExtensionPoint\b/g,
      )) {
        points += 1;
        const src = path.join(ROOT, file.split("/").slice(0, 3).join("/"));
        const specifier = `./${path.relative(src, path.join(ROOT, file)).replace(/\.ts$/, "")}`;
        const entry = (name: string) => {
          const target = path.join(src, name);
          return existsSync(target) ? readFileSync(target, "utf8") : "";
        };
        if (!entry("host.ts").includes(`"${specifier}"`)) {
          bad.push(`${file}: ${match[1]} is not in the ./host entry`);
        }
        if (entry("index.ts").includes(`"${specifier}"`)) {
          bad.push(`${file}: ${match[1]} is in the public entry`);
        }
      }
    }
    expect(points).toBeGreaterThanOrEqual(3);
    expect(bad).toEqual([]);
  });

  it("no plugin imports the ./host entry of a contract package", () => {
    const bad: string[] = [];
    for (const pattern of [
      "plugins/*/src/**/*.{ts,tsx}",
      "core/scripts/src/templates/**/*.hbs",
    ]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (isTest(file)) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        // `@checkstack/backend-api/host` has its own guard (backend-api-surface),
        // and so has `auth-backend-api/host`, which the platform's own sign-in
        // packages share (auth-strategy-contract.test.ts lists them).
        if (/"@checkstack\/(?!auth-backend-api\/)[a-z0-9-]+-backend-api\/host"/.test(source)) {
          bad.push(file);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("a contract package does not pass on another package's exports", () => {
    expect(
      passedOnPackages({
        source: 'export { a } from "@checkstack/common";\nexport type { B } from "./b";',
      }),
    ).toEqual(["@checkstack/common"]);
    const bad: string[] = [];
    for (const file of new Glob("core/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })) {
      if (isTest(file) || !CONTRACT_PACKAGE.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const name of passedOnPackages({ source })) bad.push(`${file}: ${name}`);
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
