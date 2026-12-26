import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * "Nothing selected" is `null` in every picker, so the state of one picker fits
 * the next. `undefined` stays what it is in React: a prop that was not given.
 */
const ROOT = path.resolve(import.meta.dir, "..");
/** A component, its props or a slot context: "...Picker", "...PickerProps". */
const PICKER = /(?:Picker|Combobox|SystemSelect|SatelliteSelect)(?:View)?(?:Props)?$/;
/** Props that carry the selection. `onQueryChange`, `onOpenChange` do not. */
const SELECTION = /^(?:value|selected|selectedId|onChange|onValueChange|onSelect|onPick)$/;

/** Whether `undefined` stands for a value in a type, seen through objects. */
function namesUndefined(node: ts.Node): boolean {
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return true;
  // The return type of a callback is not a selection.
  if (ts.isFunctionTypeNode(node)) return node.parameters.some((parameter) => namesUndefined(parameter));
  return ts.forEachChild(node, namesUndefined) ?? false;
}

/** The name a props type is found under: its own, or that of its component. */
function ownerOf(node: ts.Node): string {
  for (let at: ts.Node | undefined = node; at; at = at.parent) {
    if (
      (ts.isInterfaceDeclaration(at) || ts.isTypeAliasDeclaration(at) || ts.isFunctionDeclaration(at) || ts.isVariableDeclaration(at)) &&
      at.name &&
      ts.isIdentifier(at.name)
    ) {
      return at.name.text;
    }
  }
  return "";
}

export function findUndefinedSelections({ source, file }: { source: string; file: string }): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertySignature(node) && node.type && ts.isIdentifier(node.name) && SELECTION.test(node.name.text)) {
      const owner = ownerOf(node);
      if (PICKER.test(owner) && namesUndefined(node.type)) {
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        hits.push(`${file}:${line + 1} ${owner}.${node.name.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}

describe("findUndefinedSelections", () => {
  const find = (source: string) => findUndefinedSelections({ source, file: "a.tsx" });

  it("flags a value and a callback that use undefined for nothing", () => {
    expect(
      find("export interface UserPickerProps { value: string | undefined; onChange: (id: string | undefined) => void }"),
    ).toHaveLength(2);
    expect(find("export const TeamPicker: React.FC<{ onChange: (next: { id: string | undefined }) => void }> = () => null;")).toHaveLength(1);
  });

  it("accepts null, other props and other components", () => {
    expect(
      find("interface UserPickerProps { value: string | null; onChange: (id: string | null) => void; hint: string | undefined }"),
    ).toEqual([]);
    expect(find("interface FormProps { value: string | undefined }")).toEqual([]);
  });
});

describe("pickers", () => {
  it("use null for nothing selected", async () => {
    const hits: string[] = [];
    let pickers = 0;
    for await (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scan({ cwd: ROOT })) {
      if (/\.(?:test|stories)\.tsx?$/.test(file) || file.includes("/generated/")) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      if (!/(?:Picker|Combobox|Select)/.test(source)) continue;
      pickers += 1;
      hits.push(...findUndefinedSelections({ source, file }));
    }
    expect(pickers).toBeGreaterThan(20);
    expect(hits.toSorted()).toEqual([]);
  }, 60_000);
});
