import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";
import {
  PLUGIN_ERRORS_DOC_PATH,
  PLUGIN_ERROR_CODES,
} from "../core/common/src/plugin-errors";

/**
 * Guard: an error about a plugin has a stable code, and the code is explained.
 *
 * What a plugin author or an administrator sees when a plugin is declared,
 * loaded, installed or upgraded must say what is wrong and lead to the fix. So
 * on that surface every error is built with a code, every code has its section
 * on the boot rules page, and no section describes a code that is gone.
 */
const ROOT = path.join(import.meta.dir, "..");
const PAGE = "docs/src/content/docs/developer-guide/reference/boot-rules.md";

/** The files that decide whether a plugin is accepted. */
const SURFACE = [
  "core/common/src/{access-utils,capabilities,define-settings,field,gate,plugin-metadata,procedure-builder,qualified-id,routes,settings,settings-routes,shared-state,text,zod-config}.ts",
  "core/backend-api/src/{config-audit,contract-validation,extension-point,owned-registry,plugin-env,resource-inheritance,service-ref}.ts",
  "core/frontend-api/src/{api-resolver,display-names,plugin,plugin-registry,resolve-plugin-routes}.ts",
  "core/frontend/src/{plugin-export,plugin-loader}.ts",
  "core/backend/src/plugin-manager.ts",
  "core/backend/src/plugin-manager/**/*.ts",
  "core/backend/src/services/{service-registry,cache-plugin-registry,queue-plugin-registry}.ts",
  "core/backend/src/services/{compatibility-checker,plugin-bundle-resolver,plugin-manager-orchestrator}.ts",
  "core/backend/src/services/plugin-installers/**/*.ts",
];

/** Elsewhere in the foundation, an error that talks about a plugin counts too. */
const FOUNDATION = "core/{common,backend-api,frontend-api,backend}/src/**/*.{ts,tsx}";

const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8");
const scan = (pattern: string): string[] =>
  [...new Glob(pattern).scanSync({ cwd: ROOT })].filter(
    (file) => !/\.test\.|\.test-|\.fixture\.|\/testing\.ts$|\/generated\/|\/test-preload/.test(file),
  );

/** `new Error(...)` expressions of a file, with their text. */
function plainErrors(file: string): Array<{ line: number; text: string }> {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  const found: Array<{ line: number; text: string }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && node.expression.getText() === "Error") {
      found.push({
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        text: node.arguments?.[0]?.getText() ?? "",
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const HOW =
  'use pluginError({ code, message }) with a code from core/common/src/plugin-error-codes.ts, and describe a new code on the boot rules page';

describe("plugin error codes", () => {
  it("covers existing files", () => {
    for (const pattern of SURFACE) expect(scan(pattern), pattern).not.toEqual([]);
  });

  it("gives every error on the plugin surface a code", () => {
    const hits = SURFACE.flatMap((pattern) => scan(pattern)).flatMap((file) =>
      plainErrors(file).map(({ line, text }) => `${file}:${line} ${text.slice(0, 90)}: ${HOW}`),
    );
    expect(hits).toEqual([]);
  });

  it("gives every foundation error that names a plugin a code", () => {
    const hits = scan(FOUNDATION).flatMap((file) =>
      plainErrors(file)
        .filter(({ text }) => /\bplugin\b|pluginId/i.test(text))
        .map(({ line, text }) => `${file}:${line} ${text.slice(0, 90)}: ${HOW}`),
    );
    expect(hits).toEqual([]);
  });

  it("explains every code once, and only codes that exist", () => {
    const sections = [...read(PAGE).matchAll(/^### (CSP\d+)$/gm)].map((match) => match[1]!);
    expect(sections).toEqual([...PLUGIN_ERROR_CODES]);
    expect(PLUGIN_ERRORS_DOC_PATH).toBe(
      `/checkstack/${PAGE.replace("docs/src/content/docs/", "").replace(/\.md$/, "/")}`,
    );
  });

  it("lists no code that nothing uses", () => {
    const used = scan(FOUNDATION)
      .filter((file) => !file.endsWith("plugin-error-codes.ts"))
      .map((file) => read(file))
      .join("\n");
    expect(PLUGIN_ERROR_CODES.filter((code) => !used.includes(`"${code}"`))).toEqual([]);
  });
});
