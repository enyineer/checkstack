import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  DOMAIN_PLUGINS,
  PLATFORM_PLUGINS,
  pluginStem,
} from "../core/scripts/src/doctor/dependency-direction.logic.ts";

/**
 * Guards for the shape of `@checkstack/backend-api`, the package every backend
 * plugin depends on (a breaking change here breaks all plugin authors):
 *
 * 1. The root re-exports nothing of zod. Import `z` from "zod".
 * 2. The privileged `@checkstack/backend-api/host` entry point is imported only
 *    by the platform packages that ship with the host, never by a domain
 *    plugin or a `plugins/*` package (tests excepted).
 * 3. No plugin-facing code reads a host-only service off `coreServices`.
 */
const ROOT = path.join(import.meta.dir, "..");

const HOST_ENTRY = "@checkstack/backend-api/host";

/**
 * Domain packages that still reach for a host service, each with the reason and
 * the way out. Keep this list EMPTY: an entry is a design debt, not a license.
 */
const DOMAIN_HOST_EXCEPTIONS: Record<string, string> = {};

/**
 * Platform satellites that ship with the host but live under `plugins/` as
 * ordinary plugin packages (they depend only on the platform's `*-backend-api`
 * contract). Each needs the privileged entry point for a reason no plugin-facing
 * API covers yet: the local secret backend encrypts values with the platform
 * master key (`encrypt` / `decrypt`).
 */
const PLATFORM_SATELLITES_IN_PLUGINS: ReadonlySet<string> = new Set([
  "plugins/secrets-backend-local",
]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (
        ["node_modules", ".tsbuild", "dist", "generated"].includes(entry.name)
      )
        continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

const isTestFile = (file: string): boolean =>
  /\.(test|it\.test)\.tsx?$/.test(file) || file.includes("/testing/");

/** `core/<dir>` or `plugins/<dir>` of a repo-relative path. */
const packageDirOf = (relative: string): string =>
  relative.split("/").slice(0, 2).join("/");

/**
 * Whether a package may import the host entry point. Platform plugins (by stem),
 * the host and its tooling, and the platform's own satellites (`secrets-backend-local`,
 * `voice-speech-prefetch`, ...) may; domain plugins and `plugins/*` may not.
 */
function mayImportHost({ packageDir }: { packageDir: string }): boolean {
  if (PLATFORM_SATELLITES_IN_PLUGINS.has(packageDir)) return true;
  if (!packageDir.startsWith("core/")) return false;
  const directory = packageDir.slice("core/".length);
  if (
    [
      "backend",
      "backend-api",
      "satellite",
      "dev-server",
      "scripts",
      "sdk",
    ].includes(directory)
  ) {
    return true;
  }
  const stem = pluginStem({ name: `@checkstack/${directory}` });
  if (stem !== undefined) return PLATFORM_PLUGINS.includes(stem);
  // Unsuffixed platform neighbours (`secrets-backend-local`, `voice-speech-prefetch`).
  if (
    DOMAIN_PLUGINS.some(
      (domain) => directory === domain || directory.startsWith(`${domain}-`),
    )
  ) {
    return false;
  }
  return PLATFORM_PLUGINS.some(
    (platform) =>
      directory === platform || directory.startsWith(`${platform}-`),
  );
}

describe("@checkstack/backend-api surface", () => {
  it("does not re-export zod from the root", () => {
    const index = fs.readFileSync(
      path.join(ROOT, "core/backend-api/src/index.ts"),
      "utf8",
    );
    expect(index).not.toMatch(/^export[^;]*from\s+"zod"/m);
  });

  it("no package imports a zod symbol from backend-api", () => {
    const offenders: string[] = [];
    for (const area of ["core", "plugins", "scripts"]) {
      for (const file of sourceFiles(path.join(ROOT, area))) {
        const text = fs.readFileSync(file, "utf8");
        for (const match of text.matchAll(
          /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"@checkstack\/backend-api(?:\/host|\/sandbox)?"/g,
        )) {
          if (/(^|[\s,])(?:type\s+)?z(?=[\s,]|$)/.test(match[1]!)) {
            offenders.push(path.relative(ROOT, file));
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("only platform packages import the host entry point", () => {
    const offenders: string[] = [];
    for (const area of ["core", "plugins"]) {
      for (const file of sourceFiles(path.join(ROOT, area))) {
        const relative = path.relative(ROOT, file);
        if (isTestFile(file) || relative.startsWith("core/backend-api/"))
          continue;
        const text = fs.readFileSync(file, "utf8");
        if (!text.includes(HOST_ENTRY)) continue;
        const packageDir = packageDirOf(relative);
        if (mayImportHost({ packageDir })) continue;
        if (packageDir in DOMAIN_HOST_EXCEPTIONS) continue;
        offenders.push(relative);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every exception names a package that still imports the host entry point", () => {
    for (const packageDir of Object.keys(DOMAIN_HOST_EXCEPTIONS)) {
      const used = sourceFiles(path.join(ROOT, packageDir)).some(
        (file) =>
          !isTestFile(file) &&
          fs.readFileSync(file, "utf8").includes(HOST_ENTRY),
      );
      expect({ packageDir, used }).toEqual({ packageDir, used: true });
    }
  });

  it("coreServices exposes none of the host-only services", () => {
    const coreServices = fs.readFileSync(
      path.join(ROOT, "core/backend-api/src/core-services.ts"),
      "utf8",
    );
    for (const name of [
      "pluginInstallerRegistry",
      "pluginArtifactStore",
      "contractRegistry",
      "rpcClientAs",
      "rpcClientAsUser",
      "readinessRegistry",
      "wsRegistry",
      "resourceResolverRegistry",
    ]) {
      expect(coreServices).not.toMatch(new RegExp(`\\b${name}:`));
    }
  });
});
