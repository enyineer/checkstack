import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import {
  DOMAIN_PLUGINS,
  PLATFORM_PLUGINS,
  pluginStem,
} from "../core/scripts/src/doctor/dependency-direction.logic.ts";
import { NOT_A_PLUGIN } from "./public-surface.logic";

/**
 * Guard: only the platform imports a `./host` entry.
 *
 * What the packages of the platform share is in `@checkstack/<package>/host`. It
 * can remove another plugin's contributions, read the platform's encryption key
 * and more, and it changes without notice. A plugin that imports it is a plugin
 * no author outside this repository could write, and one that breaks on the next
 * release.
 *
 * The host itself and its tooling may, and so may the backends of the platform
 * plugins (auth, automation, satellite, ...), which are the implementation of
 * what the entries describe. Tests may too: they stand in for the host.
 */
const ROOT = path.join(import.meta.dir, "..");

/**
 * The other packages, with what each imports and why nothing public covers it.
 * An entry nothing uses fails the test.
 */
const EXCEPTIONS: Record<string, { from: string; reason: string }> = {
  "plugins/secrets-backend-local": {
    from: "@checkstack/backend-api/host",
    reason: "It is the built-in secret store: it encrypts with the platform's master key.",
  },
  "plugins/auth-github-backend": {
    from: "@checkstack/auth-backend-api/host",
    reason: "GitHub is one of the sign-in methods the auth plugin's own tables name.",
  },
  "core/healthcheck-backend": {
    from: "@checkstack/(automation|satellite)-backend-api/host",
    reason: "It is the one supplier of the health state and of the check bridge.",
  },
  "core/catalog-backend": {
    from: "@checkstack/triage-backend-api/host",
    reason: "It is the one supplier of the system directory.",
  },
};

const HOST_IMPORT = /["'](@checkstack\/[\w-]+\/host(?:\/[\w-]+)*)["']/g;

const hostImportsOf = (source: string): string[] =>
  [...source.replaceAll(/\/\*[\s\S]*?\*\//g, "").matchAll(HOST_IMPORT)].map((match) => match[1]!);

const isTest = (file: string): boolean =>
  /\.(?:test|stories)\.tsx?$|\/(?:stories|testing|__fixtures__)\/|\/test-[^/]+\.tsx?$/.test(file);

/** Whether a package is the host or one of the platform's own backends. */
function isPlatform({ packageDir }: { packageDir: string }): boolean {
  if (NOT_A_PLUGIN.has(packageDir)) return true;
  if (!/^core\/.+-backend(?:-|$)/.test(packageDir)) return false;
  const directory = packageDir.slice("core/".length);
  const stem = pluginStem({ name: `@checkstack/${directory}` });
  if (stem !== undefined) return PLATFORM_PLUGINS.includes(stem);
  const belongsTo = (plugin: string): boolean => directory.startsWith(`${plugin}-`);
  return !DOMAIN_PLUGINS.some(belongsTo) && PLATFORM_PLUGINS.some(belongsTo);
}

const matches = ({ from, specifier }: { from: string; specifier: string }): boolean =>
  new RegExp(`^${from}$`).test(specifier);

const imports = [...new Glob("{core,plugins}/*/{src,stories}/**/*.{ts,tsx}").scanSync({ cwd: ROOT })]
  .filter((file) => !isTest(file) && !/node_modules|\.tsbuild|\/generated\//.test(file))
  .flatMap((file) =>
    hostImportsOf(readFileSync(path.join(ROOT, file), "utf8")).map((specifier) => ({
      file,
      packageDir: file.split("/").slice(0, 2).join("/"),
      specifier,
    })),
  )
  // A package names its own entry in its own documentation and code.
  .filter(({ packageDir, specifier }) => specifier.split("/")[1] !== packageDir.split("/")[1]);

describe("the ./host entries", () => {
  it("recognizes an import and leaves a mention in a comment alone", () => {
    expect(hostImportsOf('import { a } from "@checkstack/common/host";')).toEqual([
      "@checkstack/common/host",
    ]);
    expect(hostImportsOf('await import("@checkstack/ui/host/vite-monaco")')).toEqual([
      "@checkstack/ui/host/vite-monaco",
    ]);
    expect(hostImportsOf('/** Not "@checkstack/common/host". */')).toEqual([]);
  });

  it("tells the platform from a plugin", () => {
    for (const packageDir of ["core/backend", "core/ui", "core/auth-backend", "core/frontend"]) {
      expect({ packageDir, platform: isPlatform({ packageDir }) }).toEqual({ packageDir, platform: true });
    }
    for (const packageDir of [
      "core/healthcheck-backend",
      "core/auth-frontend",
      "core/catalog-common",
      "plugins/healthcheck-http-backend",
    ]) {
      expect({ packageDir, platform: isPlatform({ packageDir }) }).toEqual({ packageDir, platform: false });
    }
  });

  it("are imported by the platform only", () => {
    expect(imports.length).toBeGreaterThan(100);
    const offenders = imports
      .filter(({ packageDir, specifier }) => {
        if (isPlatform({ packageDir })) return false;
        const exception = EXCEPTIONS[packageDir];
        return !(exception && matches({ from: exception.from, specifier }));
      })
      .map(({ file, specifier }) => `${file}: ${specifier}`);
    expect(offenders).toEqual([]);
  });

  it("are imported by no scaffold template", () => {
    const templates = [...new Glob("core/scripts/src/templates/**/*.hbs").scanSync({ cwd: ROOT })];
    expect(templates.length).toBeGreaterThan(20);
    expect(
      templates.filter((file) => hostImportsOf(readFileSync(path.join(ROOT, file), "utf8")).length > 0),
    ).toEqual([]);
  });

  it("every exception is still needed", () => {
    const unused = Object.entries(EXCEPTIONS)
      .filter(
        ([packageDir, { from }]) =>
          !imports.some(
            (entry) => entry.packageDir === packageDir && matches({ from, specifier: entry.specifier }),
          ),
      )
      .map(([packageDir]) => packageDir);
    expect(unused).toEqual([]);
  });
});
