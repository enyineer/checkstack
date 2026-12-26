import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guards for the shape of `@checkstack/backend-api`, the package every backend
 * plugin depends on (a breaking change here breaks all plugin authors). Who may
 * import its `./host` entry is checked by `scripts/host-imports.test.ts`:
 *
 * 1. The root re-exports nothing of zod. Import `z` from "zod".
 * 2. No plugin-facing code reads a host-only service off `coreServices`.
 */
const ROOT = path.join(import.meta.dir, "..");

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
