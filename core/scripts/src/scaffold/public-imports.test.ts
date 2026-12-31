import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  auditPublicImports,
  collectImports,
  splitSpecifier,
} from "./public-imports";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function write({ file, content }: { file: string; content: string }): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** A platform of two packages (one public with a snapshot, one private) and a plugin. */
function makeWorld({
  source,
  testSource = "",
  dependencies = { "@checkstack/common": "workspace:*" },
  devDependencies = {},
}: {
  source: string;
  testSource?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "public-imports-"));
  tmpDirs.push(root);
  const common = path.join(root, "platform", "common");
  write({
    file: path.join(common, "package.json"),
    content: JSON.stringify({ name: "@checkstack/common" }),
  });
  write({
    file: path.join(common, "exports-snapshot.json"),
    content: JSON.stringify({
      package: "@checkstack/common",
      hasExportsMap: true,
      entryPoints: {
        ".": { Versioned: "class", Text: "type" },
        "./extra": { helper: "function" },
      },
    }),
  });
  const internal = path.join(root, "platform", "internal");
  write({
    file: path.join(internal, "package.json"),
    content: JSON.stringify({ name: "@checkstack/internal", private: true }),
  });
  const unpinned = path.join(root, "platform", "unpinned");
  write({
    file: path.join(unpinned, "package.json"),
    content: JSON.stringify({ name: "@checkstack/unpinned" }),
  });
  const plugin = path.join(root, "plugin");
  write({
    file: path.join(plugin, "package.json"),
    content: JSON.stringify({
      name: "@acme/plugin",
      exports: { ".": { import: "./src/index.ts" } },
      dependencies,
      devDependencies,
    }),
  });
  write({ file: path.join(plugin, "src", "index.ts"), content: source });
  if (testSource) {
    write({ file: path.join(plugin, "src", "index.test.ts"), content: testSource });
  }
  const workspace = new Map([
    ["@checkstack/common", common],
    ["@checkstack/internal", internal],
    ["@checkstack/unpinned", unpinned],
  ]);
  return { plugin, workspace };
}

describe("collectImports", () => {
  it("finds imports, re-exports and dynamic imports with their named bindings", () => {
    expect(
      collectImports({
        fileName: "a.ts",
        source: [
          'import { a, b as c } from "@checkstack/common";',
          'import type { T } from "@checkstack/common/extra";',
          'export { d } from "./local";',
          'import * as ns from "zod";',
          'const lazy = () => import("@checkstack/ui");',
        ].join("\n"),
      }),
    ).toEqual([
      { specifier: "@checkstack/common", names: ["a", "b"] },
      { specifier: "@checkstack/common/extra", names: ["T"] },
      { specifier: "./local", names: ["d"] },
      { specifier: "zod", names: [] },
      { specifier: "@checkstack/ui", names: [] },
    ]);
  });

  it("splits a specifier into the package and its entry point", () => {
    expect(splitSpecifier({ specifier: "@checkstack/common" })).toEqual({
      name: "@checkstack/common",
      entry: ".",
    });
    expect(splitSpecifier({ specifier: "@checkstack/common/extra/deep" })).toEqual({
      name: "@checkstack/common",
      entry: "./extra/deep",
    });
  });
});

describe("auditPublicImports", () => {
  it("accepts a declared, published import of names the snapshot lists", () => {
    const { plugin, workspace } = makeWorld({
      source: 'import { Versioned, type Text } from "@checkstack/common";\nimport { helper } from "@checkstack/common/extra";\nexport { Versioned, helper };',
    });
    expect(auditPublicImports({ packageDir: plugin, workspace })).toEqual([]);
  });

  it("fails an imported name the package does not export (the broken-template case)", () => {
    const { plugin, workspace } = makeWorld({
      source: 'import { Versioned, DoesNotExist } from "@checkstack/common";',
    });
    expect(auditPublicImports({ packageDir: plugin, workspace })).toEqual([
      {
        file: "src/index.ts",
        specifier: "@checkstack/common",
        message: "DoesNotExist is not exported by @checkstack/common",
      },
    ]);
  });

  it("fails an entry point the package does not publish (a deep import)", () => {
    const { plugin, workspace } = makeWorld({
      source: 'import { x } from "@checkstack/common/src/internal";',
    });
    expect(auditPublicImports({ packageDir: plugin, workspace })[0]?.message).toContain(
      "no public entry point './src/internal'",
    );
  });

  it("fails an import the package.json does not declare", () => {
    const { plugin, workspace } = makeWorld({
      source: 'import { Versioned } from "@checkstack/common";',
      dependencies: {},
    });
    expect(auditPublicImports({ packageDir: plugin, workspace })[0]?.message).toContain(
      "is not in dependencies or peerDependencies",
    );
  });

  it("fails a private platform package and one without an export snapshot", () => {
    const { plugin, workspace } = makeWorld({
      source: 'import { a } from "@checkstack/internal";\nimport { b } from "@checkstack/unpinned";',
      dependencies: { "@checkstack/internal": "workspace:*", "@checkstack/unpinned": "workspace:*" },
    });
    const messages = auditPublicImports({ packageDir: plugin, workspace }).map(
      (finding) => finding.message,
    );
    expect(messages[0]).toContain("is private");
    expect(messages[1]).toContain("no exports-snapshot.json");
  });

  it("fails a package that is not part of the platform", () => {
    const { plugin, workspace } = makeWorld({
      source: 'import { a } from "@checkstack/ghost";',
      dependencies: { "@checkstack/ghost": "^1.0.0" },
    });
    expect(auditPublicImports({ packageDir: plugin, workspace })[0]?.message).toContain(
      "is not a package of this platform",
    );
  });

  it("lets a test, and any file the package does not ship, use a devDependency, but not a shipped file", () => {
    const world = makeWorld({
      source: 'export const value = 1;',
      testSource: 'import { Versioned } from "@checkstack/common";',
      dependencies: {},
      devDependencies: { "@checkstack/common": "workspace:*" },
    });
    expect(auditPublicImports({ packageDir: world.plugin, workspace: world.workspace })).toEqual([]);

    const shipped = makeWorld({
      source: 'import { Versioned } from "@checkstack/common";',
      dependencies: {},
      devDependencies: { "@checkstack/common": "workspace:*" },
    });
    expect(
      auditPublicImports({ packageDir: shipped.plugin, workspace: shipped.workspace })[0]?.message,
    ).toContain("the file is shipped");
  });

  it("follows relative imports from the entry points when deciding what ships", () => {
    const world = makeWorld({
      source: 'export * from "./inner/deep";',
      dependencies: {},
      devDependencies: { "@checkstack/common": "workspace:*" },
    });
    write({
      file: path.join(world.plugin, "src", "inner", "deep.ts"),
      content: 'import { Versioned } from "@checkstack/common";\nexport { Versioned };',
    });
    expect(
      auditPublicImports({ packageDir: world.plugin, workspace: world.workspace })[0]?.file,
    ).toBe("src/inner/deep.ts");
  });
});
