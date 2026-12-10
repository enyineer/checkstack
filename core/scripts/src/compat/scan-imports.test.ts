import { describe, expect, test } from "bun:test";
import { scanImports, splitSpecifier } from "./scan-imports";

function scan({ sourceText }: { sourceText: string }) {
  return scanImports({ file: "a.tsx", sourceText });
}

describe("scanImports", () => {
  test("named imports with type-only markers and positions", () => {
    const [use] = scan({
      sourceText: `\nimport { a, type B, c as d } from "@checkstack/backend-api";`,
    });
    expect(use?.kind).toBe("named");
    expect(use?.line).toBe(2);
    expect(use?.names.map(({ name, typeOnly }) => [name, typeOnly])).toEqual([
      ["a", false],
      ["B", true],
      ["c", false],
    ]);
  });

  test("import type marks every name type-only", () => {
    const [use] = scan({
      sourceText: `import type { A } from "@checkstack/common";`,
    });
    expect(use?.names[0]?.typeOnly).toBe(true);
  });

  test("default, namespace and side-effect imports", () => {
    const uses = scan({
      sourceText: `
        import Def from "@checkstack/a";
        import * as ui from "@checkstack/ui";
        import "@checkstack/side";
        const x = ui.Button;
        type T = ui.ButtonProps;
      `,
    });
    expect(uses.map((use) => use.kind)).toEqual([
      "default",
      "namespace",
      "side-effect",
    ]);
    expect(uses[0]?.names[0]?.name).toBe("default");
    expect(
      uses[1]?.namespaceMembers.map(({ name, typeOnly }) => [name, typeOnly]),
    ).toEqual([
      ["Button", false],
      ["ButtonProps", true],
    ]);
  });

  test("re-exports, dynamic imports and subpaths; ignores other packages", () => {
    const uses = scan({
      sourceText: `
        export { x } from "@checkstack/common";
        export * from "@checkstack/ui/code-editor";
        const m = await import("@checkstack/lazy");
        import { y } from "react";
      `,
    });
    expect(uses.map((use) => [use.kind, use.specifier])).toEqual([
      ["re-export", "@checkstack/common"],
      ["re-export", "@checkstack/ui/code-editor"],
      ["dynamic", "@checkstack/lazy"],
    ]);
    expect(uses[0]?.names[0]?.name).toBe("x");
    expect(uses[1]?.names).toEqual([]);
  });
});

describe("splitSpecifier", () => {
  test("separates package and subpath", () => {
    expect(splitSpecifier({ specifier: "@checkstack/ui" })).toEqual({
      packageName: "@checkstack/ui",
      subpath: ".",
    });
    expect(splitSpecifier({ specifier: "@checkstack/ui/a/b" })).toEqual({
      packageName: "@checkstack/ui",
      subpath: "./a/b",
    });
  });
});
