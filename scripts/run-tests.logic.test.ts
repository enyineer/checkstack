import { describe, expect, it } from "bun:test";
import { applyPathFilters, parseTestArgs } from "./run-tests.logic";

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
