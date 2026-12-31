import { describe, expect, it } from "bun:test";
import { applyPathFilters, classifyTestFile, parseTestArgs } from "./run-tests.logic";

describe("parseTestArgs", () => {
  it("separates positional path filters from flags", () => {
    expect(
      parseTestArgs({ args: ["core/backend-api/src/rpc.test.ts", "--bail"] }),
    ).toEqual({
      filters: ["core/backend-api/src/rpc.test.ts"],
      flags: ["--bail"],
    });
  });

  it("keeps the value of a value-taking flag with the flag", () => {
    expect(
      parseTestArgs({ args: ["--timeout", "5000", "rpc", "-t", "parentScope"] }),
    ).toEqual({
      filters: ["rpc"],
      flags: ["--timeout", "5000", "-t", "parentScope"],
    });
  });

  it("treats --flag=value as a single flag", () => {
    expect(parseTestArgs({ args: ["--timeout=10", "rpc"] })).toEqual({
      filters: ["rpc"],
      flags: ["--timeout=10"],
    });
  });

  it("returns empty filters when only flags are given", () => {
    expect(parseTestArgs({ args: ["--bail"] }).filters).toEqual([]);
  });
});

describe("applyPathFilters", () => {
  const files = ["core/a/x.test.ts", "core/b/y.test.ts", "plugins/c/z.test.tsx"];

  it("returns every file without filters", () => {
    expect(applyPathFilters({ files, filters: [] })).toEqual(files);
  });

  it("narrows by path substring, directory or exact file", () => {
    expect(applyPathFilters({ files, filters: ["core/b"] })).toEqual([
      "core/b/y.test.ts",
    ]);
    expect(applyPathFilters({ files, filters: ["./plugins/c/"] })).toEqual([
      "plugins/c/z.test.tsx",
    ]);
    expect(
      applyPathFilters({ files, filters: ["core/a/x.test.ts", "z.test"] }),
    ).toEqual(["core/a/x.test.ts", "plugins/c/z.test.tsx"]);
  });

  it("returns nothing when no file matches", () => {
    expect(applyPathFilters({ files, filters: ["nope"] })).toEqual([]);
  });
});

describe("classifyTestFile", () => {
  it("isolates a .ts test that registers a DOM (it replaces Response/fetch for every later file)", () => {
    expect(
      classifyTestFile({
        file: "core/x-frontend/src/gates.test.ts",
        source: 'import "@checkstack/test-utils-frontend/setup";\n',
      }),
    ).toBe("isolated");
  });

  it("isolates a .ts test that loads the DOM through @checkstack/test-dom-setup", () => {
    // Regression: `ownControl.test.ts` did this, ran in the shared process and
    // replaced `fetch`/`Response` for ~100 later real-HTTP tests.
    expect(
      classifyTestFile({
        file: "core/ui/src/components/ownControl.test.ts",
        source: 'import "@checkstack/test-dom-setup";\n',
      }),
    ).toBe("isolated");
  });

  it("isolates .tsx files and global polluters, keeps plain tests shared", () => {
    expect(classifyTestFile({ file: "a.test.tsx", source: "" })).toBe("isolated");
    expect(classifyTestFile({ file: "a.test.ts", source: 'mock.module("x", () => ({}));' })).toBe(
      "isolated",
    );
    expect(classifyTestFile({ file: "a.test.ts", source: "globalThis.fetch = f;" })).toBe("isolated");
    expect(classifyTestFile({ file: "a.test.ts", source: "expect(1).toBe(1);" })).toBe("shared");
  });

  it("keeps ink tests shared (yoga crashes under isolation)", () => {
    expect(
      classifyTestFile({ file: "a.test.tsx", source: 'import { render } from "ink-testing-library";' }),
    ).toBe("shared");
  });
});

describe("the test files of the DOM setup itself", () => {
  it("run on their own: they load it by a relative path, which names no package", () => {
    expect(
      classifyTestFile({
        file: "core/test-dom-setup/src/control-rows.test.ts",
        source: 'import "./index";',
      }),
    ).toBe("isolated");
  });
});
