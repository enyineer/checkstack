import { describe, expect, test } from "bun:test";
import {
  ScriptContextExtractionError,
  extractDeclareModuleBlock,
  resolveScriptContext,
  type ScriptContextDefinition,
} from "./script-context";

const BUNDLE = [
  'declare module "@acme/sdk/a" {\n  export function defineA(fn: () => void): void;\n  interface Ctx { readonly b: { readonly c: string } }\n}',
  'declare module "@acme/sdk/b" { export const z: number; }',
].join("\n");

const tsContext: ScriptContextDefinition = {
  id: "acme-script",
  label: "Acme script",
  language: "typescript",
  sdkModule: "@acme/sdk/a",
  helper: "defineA",
  allowsManagedPackages: true,
  starterExample: "defineA(() => {});",
};

const shellContext: ScriptContextDefinition = {
  id: "acme-shell",
  label: "Acme shell",
  language: "shell",
  allowsManagedPackages: false,
  shellEnv: [{ name: "ACME_ID", description: "The id." }],
  starterExample: "echo $ACME_ID",
};

describe("extractDeclareModuleBlock", () => {
  test("brace-matches a nested block and stops before the next module", () => {
    const block = extractDeclareModuleBlock({
      bundle: BUNDLE,
      moduleName: "@acme/sdk/a",
    });
    expect(block).toContain("readonly c: string");
    expect(block).not.toContain("export const z");
  });

  test("throws a clear error for a missing module", () => {
    expect(() =>
      extractDeclareModuleBlock({ bundle: BUNDLE, moduleName: "@acme/none" }),
    ).toThrow(ScriptContextExtractionError);
  });
});

describe("resolveScriptContext", () => {
  test("a TypeScript context extracts its module and keeps its helper", () => {
    const resolved = resolveScriptContext({
      definition: tsContext,
      bundle: BUNDLE,
    });
    expect(resolved.context).toBe("acme-script");
    expect(resolved.language).toBe("typescript");
    expect(resolved.helper).toBe("defineA");
    expect(resolved.declarations).toContain("defineA");
    expect(resolved.declarations).not.toContain("export const z");
    expect(resolved.allowsManagedPackages).toBe(true);
    expect(resolved.shellEnv).toBeUndefined();
  });

  test("a shell context renders its env table and has no SDK module", () => {
    const resolved = resolveScriptContext({
      definition: shellContext,
      bundle: BUNDLE,
    });
    expect(resolved.language).toBe("shell");
    expect(resolved.sdkModule).toBeUndefined();
    expect(resolved.shellEnv).toBe(shellContext.shellEnv);
    expect(resolved.declarations).toContain("ACME_ID");
  });

  test("a TypeScript context without an SDK module is rejected", () => {
    expect(() =>
      resolveScriptContext({
        definition: { ...tsContext, sdkModule: undefined },
        bundle: BUNDLE,
      }),
    ).toThrow(ScriptContextExtractionError);
  });
});
