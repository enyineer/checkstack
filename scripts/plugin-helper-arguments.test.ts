import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";
import { pluginErrorCodeOf } from "../core/common/src/plugin-errors";

/**
 * Guard: a helper that declares something for a plugin says what is wrong when
 * it is called without the plugin.
 *
 * Every such helper takes one object with `plugin: pluginMetadata`. Called the
 * old way (`defineAccessRule(metadata, { ... })`) or without it, it used to fail
 * with "undefined is not an object (evaluating 'plugin.pluginId')", which names
 * neither the helper nor the argument. So each one is CALLED here without the
 * argument and has to answer with the coded error.
 */
const ROOT = path.join(import.meta.dir, "..");

/** The packages plugin authors import. */
const PACKAGES = [
  "core/common/src/**/*.{ts,tsx}",
  "core/frontend-api/src/**/*.{ts,tsx}",
  "core/*-common/src/**/*.{ts,tsx}",
  "core/backend-api/src/**/*.{ts,tsx}",
  "core/*-backend-api/src/**/*.{ts,tsx}",
  "plugins/*-common/src/**/*.{ts,tsx}",
];

const OWNER_ARGUMENTS = new Set(["plugin", "pluginMetadata"]);

interface Helper {
  file: string;
  name: string;
  argument: string;
}

/** The members of a type literal, or of an interface/alias of the same file. */
function membersOf({
  type,
  source,
}: {
  type: ts.TypeNode | undefined;
  source: ts.SourceFile;
}): readonly ts.TypeElement[] {
  if (type === undefined) return [];
  if (ts.isTypeLiteralNode(type)) return type.members;
  if (ts.isIntersectionTypeNode(type)) {
    return type.types.flatMap((part) => membersOf({ type: part, source }));
  }
  if (!ts.isTypeReferenceNode(type)) return [];
  const name = type.typeName.getText(source);
  return source.statements.flatMap((statement) => {
    if (ts.isInterfaceDeclaration(statement) && statement.name.text === name) {
      return [...statement.members];
    }
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === name) {
      return [...membersOf({ type: statement.type, source })];
    }
    return [];
  });
}

/** Exported functions whose first argument is an object with a required owner. */
function helpersIn({ file, text }: { file: string; text: string }): Helper[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((statement) => {
    if (!ts.isFunctionDeclaration(statement) || !statement.name) return [];
    if (!statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return [];
    if (!/^(define|create|extensionScope|qualified)/.test(statement.name.text)) return [];
    const owner = membersOf({ type: statement.parameters[0]?.type, source }).find(
      (member) =>
        member.name !== undefined &&
        member.questionToken === undefined &&
        OWNER_ARGUMENTS.has(member.name.getText(source)),
    );
    if (!owner?.name) return [];
    return [{ file, name: statement.name.text, argument: owner.name.getText(source) }];
  });
}

const HELPERS = PACKAGES.flatMap((pattern) => [...new Glob(pattern).scanSync({ cwd: ROOT })])
  .filter((file) => !/\.test\.|\.fixture\.|\.stories\.|\/generated\//.test(file))
  .toSorted()
  .flatMap((file) => helpersIn({ file, text: readFileSync(path.join(ROOT, file), "utf8") }));

describe("helpers that declare something for a plugin", () => {
  it("finds inline and named argument types", () => {
    const text = `
      export interface Input { plugin: P; id: string }
      export function defineA(input: Input) {}
      export function createB({ pluginMetadata }: { pluginMetadata: P }) {}
      export function createC({ plugin }: { plugin?: P }) {}
      export function readD({ plugin }: { plugin: P }) {}
    `;
    expect(helpersIn({ file: "x.ts", text }).map(({ name, argument }) => [name, argument])).toEqual([
      ["defineA", "plugin"],
      ["createB", "pluginMetadata"],
    ]);
    const names = HELPERS.map(({ name }) => name);
    for (const name of ["defineAccessRule", "defineHook", "createRoutes", "createSlot", "createServiceRef"]) {
      expect(names).toContain(name);
    }
  });

  it("name themselves and the missing argument", async () => {
    const wrong: string[] = [];
    for (const { file, name, argument } of HELPERS) {
      const module = (await import(path.join(ROOT, file))) as Record<string, unknown>;
      const helper = module[name] as (args: object) => unknown;
      let failure: unknown;
      try {
        helper({});
      } catch (error) {
        failure = error;
      }
      const message = failure instanceof Error ? failure.message : "it did not throw";
      if (
        pluginErrorCodeOf(failure) !== "CSP317" ||
        !message.startsWith(`${name}: the argument \`${argument}\` is missing.`)
      ) {
        wrong.push(
          `${file} ${name}({}): ${message}. Read the plugin id with declaringPluginId({ plugin, what: "${name}" }) from @checkstack/common.`,
        );
      }
    }
    expect(wrong).toEqual([]);
  });
});
