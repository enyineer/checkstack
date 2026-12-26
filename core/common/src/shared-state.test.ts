import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
import path from "node:path";
import { PluginRuleError, pluginErrorCodeOf } from "./plugin-errors";
import { sharedState } from "./shared-state";

/** Load a second copy of this package's modules, as a plugin that brings its own does. */
async function secondCopy(): Promise<{
  state: typeof import("./shared-state");
  errors: typeof import("./plugin-errors");
  dispose: () => void;
}> {
  const dir = mkdtempSync(path.join(import.meta.dir, ".copy-"));
  for (const file of ["shared-state", "plugin-errors", "plugin-error-codes", "docs-links", "docs-base"]) {
    copyFileSync(path.join(import.meta.dir, `${file}.ts`), path.join(dir, `${file}.ts`));
  }
  return {
    state: await import(path.join(dir, "shared-state.ts")),
    errors: await import(path.join(dir, "plugin-errors.ts")),
    dispose: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe("state shared between copies of a package", () => {
  it("is one object for every copy, and refuses a copy with another shape", async () => {
    const copy = await secondCopy();
    try {
      const mine = sharedState({ key: "test.shared", create: () => new Map([["a", 1]]) });
      const theirs = copy.state.sharedState({
        key: "test.shared",
        create: () => new Map<string, number>(),
      });
      expect(theirs).toBe(mine);
      expect(() =>
        copy.state.sharedState({ key: "test.shared", version: 2, create: () => new Map() }),
      ).toThrow("[CSP103]");
    } finally {
      copy.dispose();
    }
  });

  it("recognizes an error of another copy, where instanceof does not", async () => {
    const copy = await secondCopy();
    try {
      const error = new copy.errors.PluginRuleError({ code: "CSP410", message: "x" });
      expect(error instanceof PluginRuleError).toBe(false);
      expect(pluginErrorCodeOf(new Error("wrapped", { cause: error }))).toBe("CSP410");
    } finally {
      copy.dispose();
    }
  });

  it("does not take a plain object for a branded one", () => {
    expect({ code: "CSP410", message: "x" } instanceof PluginRuleError).toBe(false);
    expect(pluginErrorCodeOf({ code: "CSP410" })).toBeUndefined();
  });
});

describe("PluginRuleError", () => {
  it("carries the code in the message, once", () => {
    const inner = new PluginRuleError({ code: "CSP302", message: "bad id" });
    expect(inner.message).toBe("bad id [CSP302]");
    const outer = new PluginRuleError({ code: "CSP302", message: `Plugin 'a': ${inner.message}` });
    expect(outer.message).toBe("Plugin 'a': bad id [CSP302]");
  });
});
