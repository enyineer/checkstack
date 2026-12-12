import { describe, expect, test } from "bun:test";
import type { ExportSnapshot } from "../export-snapshot/schema";
import { checkCompat } from "./check";
import { scanImports } from "./scan-imports";

const host: ExportSnapshot = {
  package: "@checkstack/host",
  hasExportsMap: true,
  entryPoints: {
    ".": {
      present: "function",
      Shape: "interface",
      Cls: "class",
      default: "const",
    },
    "./sub": { subValue: "const" },
  },
  patterns: ["./src/*"],
};
const snapshots = new Map([[host.package, host]]);

function check({ source, strict }: { source: string; strict?: boolean }) {
  return checkCompat({
    imports: scanImports({ file: "x.ts", sourceText: source }),
    snapshots,
    strict,
  });
}

describe("checkCompat", () => {
  test("all present: no findings", () => {
    const result = check({
      source: `import { present, type Shape, Cls } from "@checkstack/host";
               import Def from "@checkstack/host";
               import { subValue } from "@checkstack/host/sub";`,
    });
    expect(result.findings).toEqual([]);
    expect(result.checkedNames).toBe(5);
  });

  test("missing value export is an error with location", () => {
    const result = check({
      source: `\nimport { gone } from "@checkstack/host";`,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      severity: "error",
      code: "missing-export",
      name: "gone",
      line: 2,
    });
  });

  test("missing type export is an error too", () => {
    const result = check({
      source: `import type { GoneType } from "@checkstack/host";`,
    });
    expect(result.findings[0]).toMatchObject({
      severity: "error",
      name: "GoneType",
    });
  });

  test("a plain named import of a type is fine", () => {
    expect(
      check({ source: `import { Shape } from "@checkstack/host";` }).findings,
    ).toEqual([]);
  });

  test("namespace imports check the accessed members", () => {
    const result = check({
      source: `import * as h from "@checkstack/host";
               h.present(); h.nope(); h.Shape;`,
    });
    expect(result.findings.map(({ code, name }) => [code, name])).toEqual([
      ["missing-export", "nope"],
      ["kind-mismatch", "Shape"],
    ]);
    expect(result.findings[1]?.severity).toBe("warning");
  });

  test("subpath imports: missing entry point, wildcard and unknown names", () => {
    const missing = check({
      source: `import { a } from "@checkstack/host/removed";`,
    });
    expect(missing.findings[0]).toMatchObject({
      severity: "error",
      code: "missing-entry-point",
    });
    expect(
      check({ source: `import { a } from "@checkstack/host/src/file";` })
        .findings,
    ).toEqual([]);
    const gone = check({
      source: `import { nope } from "@checkstack/host/sub";`,
    });
    expect(gone.findings[0]?.code).toBe("missing-export");
  });

  test("deep imports into a package without an exports map are not checked", () => {
    const legacy: ExportSnapshot = {
      package: "@checkstack/legacy",
      hasExportsMap: false,
      entryPoints: { ".": { a: "const" } },
      patterns: [],
    };
    const result = checkCompat({
      imports: scanImports({
        file: "x.ts",
        sourceText: `import { z } from "@checkstack/legacy/src/deep";`,
      }),
      snapshots: new Map([[legacy.package, legacy]]),
    });
    expect(result.findings).toEqual([]);
  });

  test("missing snapshot warns once (error when strict); own packages are skipped", () => {
    const source = `import { a } from "@checkstack/unknown";
                    import { b } from "@checkstack/unknown";
                    import { c } from "@checkstack/sibling";`;
    const lenient = checkCompat({
      imports: scanImports({ file: "x.ts", sourceText: source }),
      snapshots,
      ownPackages: new Set(["@checkstack/sibling"]),
    });
    expect(lenient.findings).toHaveLength(1);
    expect(lenient.findings[0]).toMatchObject({
      severity: "warning",
      code: "no-snapshot",
    });
    expect(check({ source, strict: true }).findings[0]?.severity).toBe("error");
  });
});
