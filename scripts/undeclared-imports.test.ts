import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import {
  findUndeclaredImports,
  formatUndeclaredImports,
  importSpecifiersOf,
  packageNameOf,
  type PackageManifest,
} from "./undeclared-imports.logic.ts";

const ROOT = join(import.meta.dir, "..");
const SKIP_DIRS = /(^|\/)(node_modules|\.tsbuild|dist|build|storybook-static|coverage)\//;

describe("packageNameOf", () => {
  it("names plain and scoped packages, including subpaths", () => {
    expect(packageNameOf({ specifier: "zod" })).toBe("zod");
    expect(packageNameOf({ specifier: "zod/v4" })).toBe("zod");
    expect(packageNameOf({ specifier: "@checkstack/ui" })).toBe("@checkstack/ui");
    expect(packageNameOf({ specifier: "@scope/pkg/sub/path" })).toBe("@scope/pkg");
  });

  it("ignores relative paths, builtins, runtime and virtual modules, and aliases", () => {
    for (const specifier of ["./a", "../b", "/abs", "fs", "node:fs", "bun:test", "bun", "virtual:x", "@/lib", "~/lib"]) {
      expect(packageNameOf({ specifier })).toBeUndefined();
    }
  });
});

describe("importSpecifiersOf", () => {
  it("sees runtime, type-only, re-export and dynamic imports", () => {
    const source = [
      'import a from "pkg-a";',
      'import type { B } from "pkg-b";',
      'export { c } from "pkg-c";',
      'const d = await import("pkg-d");',
    ].join("\n");
    expect(importSpecifiersOf({ source }).sort()).toEqual(["pkg-a", "pkg-b", "pkg-c", "pkg-d"]);
  });

  it("does not mistake text inside strings or templates for an import", () => {
    const source = 'const t = `import x from "not-a-dep";`;\nconst s = "export * from \\"nope\\"";';
    expect(importSpecifiersOf({ source })).toEqual([]);
  });
});

describe("findUndeclaredImports", () => {
  const manifest: PackageManifest = {
    name: "@checkstack/self",
    dependencies: { zod: "^4" },
    devDependencies: { "@testing-library/react": "^16", "@types/node-forge": "^1" },
  };

  it("reports a package the manifest never declares (the telemetry-frontend case)", () => {
    const found = findUndeclaredImports({
      manifest: { name: "x", devDependencies: {} },
      files: [{ path: "src/a.test.tsx", source: 'import { render } from "@testing-library/react";' }],
    });
    expect(found).toEqual([
      { file: "src/a.test.tsx", specifier: "@testing-library/react", packageName: "@testing-library/react" },
    ]);
  });

  it("accepts declared deps, dev deps, the package itself and @types-only packages", () => {
    const files = [
      { path: "src/a.ts", source: 'import { z } from "zod";\nimport "@checkstack/self/sub";' },
      { path: "src/a.test.tsx", source: 'import { render } from "@testing-library/react";' },
      { path: "src/b.ts", source: 'import type forge from "node-forge";' },
    ];
    expect(findUndeclaredImports({ manifest, files })).toEqual([]);
  });
});

describe("every workspace package declares what it imports", () => {
  it("has no undeclared bare imports", async () => {
    const byPackage: { packageDir: string; imports: ReturnType<typeof findUndeclaredImports> }[] = [];
    for await (const manifestPath of new Glob("{core,plugins}/*/package.json").scan(ROOT)) {
      const packageDir = dirname(manifestPath);
      const manifest = JSON.parse(readFileSync(join(ROOT, manifestPath), "utf8")) as PackageManifest;
      const files: { path: string; source: string }[] = [];
      for await (const file of new Glob("**/*.{ts,tsx,mts,cts}").scan(join(ROOT, packageDir))) {
        if (SKIP_DIRS.test(file) || file.endsWith(".d.ts")) continue;
        files.push({ path: `${packageDir}/${file}`, source: readFileSync(join(ROOT, packageDir, file), "utf8") });
      }
      byPackage.push({ packageDir, imports: findUndeclaredImports({ manifest, files }) });
    }
    const report = formatUndeclaredImports({ byPackage });
    if (report) {
      throw new Error(
        `Packages import modules they do not declare. Add each one to the package's own ` +
          `dependencies (or devDependencies for test-only use), then run ` +
          `\`bun install\` and \`bun run typecheck:references:generate\`:\n${report}`,
      );
    }
    expect(report).toBe("");
  });
});
