import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import path from "node:path";
import ts from "typescript";

/**
 * Guard (H13): every label-like field of a slot's METADATA type, of a metadata
 * return type, and of a `RegistryDefinition` (and every interface that extends
 * it) is declared `Text`, never `string`.
 *
 * `Text` (`@checkstack/common`) is a plain string OR a message ref, so a
 * translation provider can be added after 1.0 without changing a definition
 * type. A `string` label in a contract type would turn into a breaking change
 * the day that happens (fillers keep compiling, but every reader that renders
 * the field now receives an object).
 *
 * What is walked, syntactically (no type checker):
 *  - the SECOND generic argument of every `createSlot<Context, Metadata>(...)`:
 *    the metadata. Property types, function-property RETURN types, array
 *    elements and unions are followed to the interfaces / type literals they
 *    name (parameters are inputs, not contract output, and are not followed);
 *  - the FIRST generic argument (the context): only its own properties, not the
 *    entities nested in it (a `System` carries a `description` that is DATA);
 *  - `RegistryDefinition` and every interface extending it, own properties.
 *
 * A label-like field is named `label`, `title`, `description`, `placeholder`,
 * `summary`, `subtitle`, `*Label`, `*Title` or `*Description`.
 *
 * The allow-list holds fields that are legitimately plain strings. Each entry
 * says why; a stale entry (no longer matching a violation) fails the second test.
 */
const ROOT = path.join(import.meta.dir, "..");

const LABEL_LIKE =
  /^(label|title|description|placeholder|summary|subtitle|.*Label|.*Title|.*Description)$/;

/** `<repo path>#<Interface>.<property>` -> why a plain string is correct. */
const ALLOWED: Record<string, string> = {
  "core/automation-common/src/entity-link-slot.ts#AutomationEntityLink.label":
    "the resolved entity's display NAME (runtime data returned by a resolver, e.g. a system name), not a definition label",
  "core/auth-common/src/slots.ts#SignInMethodContext.label":
    "context value: the strategy's label, already resolved by the login page for the filler to display",
  "core/healthcheck-common/src/slots.ts#ResultViewerSlotContext.label":
    "context value: the collector's resolved display name handed to the viewer",
  "core/common/src/access-utils.ts#AccessRule.description":
    "an access rule's documentation, served by the auth plugin from the rule registry (a wire shape, not slot metadata)",
  "core/common/src/access-utils.ts#AccessRule.resourceLabel":
    "same: the rule's resource noun, part of the access-rule wire shape",
  "core/dashboards-common/src/data-frames.ts#TableColumn.label":
    "a data-frame column header produced at query time by a data source (runtime data)",
  "core/dashboards-common/src/slots.ts#VisualizationProps.title":
    "the user-authored panel title handed to a visualization (runtime data)",
  "core/dashboards-common/src/slots.ts#VisualizationProps.description":
    "the user-authored panel description handed to a visualization (runtime data)",
  "core/frontend-api/src/form-slots.ts#FieldRendererProps.label":
    "props handed to a field renderer: the host has already resolved the field's Text",
  "core/frontend-api/src/form-slots.ts#FieldRendererProps.description":
    "props handed to a field renderer: the host has already resolved the field's Text",
  "core/status-page-common/src/slots.ts#StatusWidgetRendererProps.label":
    "the status-page author's own widget label (runtime data) handed to the renderer",
  "core/ui/src/components/charts/TimeSeriesChart.tsx#TimeSeries.label":
    "a chart series name built from data (a stream or system name) at render time",
};

interface Declaration {
  file: string;
  name: string;
  members: readonly ts.TypeElement[];
  /** Type nodes of the declaration's `extends` clause / intersection parts. */
  parents: readonly ts.TypeNode[];
}

async function sourceFiles(): Promise<{ file: string; source: ts.SourceFile }[]> {
  const out: { file: string; source: ts.SourceFile }[] = [];
  for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
    for await (const file of new Glob(pattern).scan({ cwd: ROOT })) {
      if (
        file.includes("node_modules") ||
        file.includes(".tsbuild") ||
        file.includes("generated/") ||
        /\.(test|stories)\.tsx?$/.test(file) ||
        file.endsWith(".d.ts")
      ) {
        continue;
      }
      const text = await Bun.file(path.join(ROOT, file)).text();
      out.push({
        file,
        source: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
      });
    }
  }
  return out;
}

function membersOfType(node: ts.TypeNode): {
  members: ts.TypeElement[];
  parents: ts.TypeNode[];
} {
  if (ts.isTypeLiteralNode(node)) return { members: [...node.members], parents: [] };
  if (ts.isParenthesizedTypeNode(node)) return membersOfType(node.type);
  if (ts.isIntersectionTypeNode(node)) {
    const members: ts.TypeElement[] = [];
    const parents: ts.TypeNode[] = [];
    for (const part of node.types) {
      if (ts.isTypeLiteralNode(part)) members.push(...part.members);
      else parents.push(part);
    }
    return { members, parents };
  }
  return { members: [], parents: [node] };
}

function collect(files: readonly { file: string; source: ts.SourceFile }[]) {
  const declarations = new Map<string, Declaration[]>();
  const slotCalls: { file: string; call: ts.CallExpression }[] = [];
  const add = (declaration: Declaration) => {
    const list = declarations.get(declaration.name) ?? [];
    list.push(declaration);
    declarations.set(declaration.name, list);
  };
  for (const { file, source } of files) {
    const visit = (node: ts.Node) => {
      if (ts.isInterfaceDeclaration(node)) {
        add({
          file,
          name: node.name.text,
          members: node.members,
          parents: (node.heritageClauses ?? []).flatMap((clause) =>
            clause.token === ts.SyntaxKind.ExtendsKeyword
              ? clause.types.map((t) => t as unknown as ts.TypeNode)
              : [],
          ),
        });
      } else if (ts.isTypeAliasDeclaration(node)) {
        const { members, parents } = membersOfType(node.type);
        add({ file, name: node.name.text, members, parents: [...parents, node.type] });
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "createSlot" &&
        node.typeArguments &&
        node.typeArguments.length > 0
      ) {
        slotCalls.push({ file, call: node });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { declarations, slotCalls };
}

/** Names a type node refers to (references only; function parameters are skipped). */
function referencedNames(node: ts.TypeNode): string[] {
  const names: string[] = [];
  const walk = (current: ts.TypeNode) => {
    if (ts.isTypeReferenceNode(current)) {
      names.push(ts.isIdentifier(current.typeName) ? current.typeName.text : current.typeName.right.text);
      for (const arg of current.typeArguments ?? []) walk(arg);
    } else if (ts.isExpressionWithTypeArguments(current as unknown as ts.Node)) {
      const expression = (current as unknown as ts.ExpressionWithTypeArguments).expression;
      if (ts.isIdentifier(expression)) names.push(expression.text);
    } else if (ts.isArrayTypeNode(current)) walk(current.elementType);
    else if (ts.isUnionTypeNode(current) || ts.isIntersectionTypeNode(current)) {
      for (const part of current.types) walk(part);
    } else if (ts.isParenthesizedTypeNode(current)) walk(current.type);
    else if (ts.isFunctionTypeNode(current)) walk(current.type);
    else if (ts.isTypeOperatorNode(current)) walk(current.type);
  };
  walk(node);
  return names;
}

function isPlainString(node: ts.TypeNode | undefined): boolean {
  if (!node) return false;
  if (node.kind === ts.SyntaxKind.StringKeyword) return true;
  if (ts.isParenthesizedTypeNode(node)) return isPlainString(node.type);
  if (ts.isUnionTypeNode(node)) {
    const rest = node.types.filter(
      (part) =>
        part.kind !== ts.SyntaxKind.UndefinedKeyword &&
        !(ts.isLiteralTypeNode(part) && part.literal.kind === ts.SyntaxKind.NullKeyword),
    );
    return rest.length > 0 && rest.every((part) => isPlainString(part));
  }
  return false;
}

interface Scan {
  declarations: Map<string, Declaration[]>;
}

/** Violations of `declaration`'s own members (and parents when `deep`). */
function scanDeclaration({
  declaration,
  scan,
  deep,
  seen,
  violations,
}: {
  declaration: Declaration;
  scan: Scan;
  deep: boolean;
  seen: Set<Declaration>;
  violations: Map<string, string>;
}): void {
  if (seen.has(declaration)) return;
  seen.add(declaration);
  const follow = (names: readonly string[]) => {
    for (const name of names) {
      for (const next of scan.declarations.get(name) ?? []) {
        scanDeclaration({ declaration: next, scan, deep, seen, violations });
      }
    }
  };
  for (const member of declaration.members) {
    if (!ts.isPropertySignature(member) && !ts.isMethodSignature(member)) continue;
    const propertyName = member.name && ts.isIdentifier(member.name) ? member.name.text : undefined;
    if (!propertyName) continue;
    const type = ts.isPropertySignature(member) ? member.type : member.type;
    if (LABEL_LIKE.test(propertyName) && isPlainString(type)) {
      violations.set(`${declaration.file}#${declaration.name}.${propertyName}`, "plain string");
    }
    if (deep && type) follow(referencedNames(type));
  }
  // Parents (`extends Foo`, `A & B`) always contribute their own members.
  for (const parent of declaration.parents) {
    for (const name of referencedNames(parent)) {
      for (const next of scan.declarations.get(name) ?? []) {
        scanDeclaration({ declaration: next, scan, deep, seen, violations });
      }
    }
  }
}

async function findViolations(): Promise<Map<string, string>> {
  const files = await sourceFiles();
  const { declarations, slotCalls } = collect(files);
  const scan: Scan = { declarations };
  const violations = new Map<string, string>();

  const scanTypeNode = ({
    node,
    file,
    deep,
  }: {
    node: ts.TypeNode;
    file: string;
    deep: boolean;
  }) => {
    const { members, parents } = membersOfType(node);
    const inline: Declaration = { file, name: "<inline>", members, parents };
    scanDeclaration({ declaration: inline, scan, deep, seen: new Set(), violations });
    for (const name of referencedNames(node)) {
      for (const declaration of declarations.get(name) ?? []) {
        scanDeclaration({ declaration, scan, deep, seen: new Set(), violations });
      }
    }
  };

  for (const { file, call } of slotCalls) {
    const [context, metadata] = call.typeArguments ?? [];
    if (context) scanTypeNode({ node: context, file, deep: false });
    if (metadata) scanTypeNode({ node: metadata, file, deep: true });
  }
  for (const list of declarations.values()) {
    for (const declaration of list) {
      const extendsRegistry = declaration.parents.some((parent) =>
        referencedNames(parent).includes("RegistryDefinition"),
      );
      if (declaration.name === "RegistryDefinition" || extendsRegistry) {
        scanDeclaration({
          declaration: { ...declaration, parents: [] },
          scan,
          deep: false,
          seen: new Set(),
          violations,
        });
      }
    }
  }
  // Inline literals have no stable name: report them under the file.
  for (const key of [...violations.keys()]) {
    if (key.includes("#<inline>.")) {
      violations.set(key.replace("#<inline>.", "#(slot metadata literal)."), "plain string");
      violations.delete(key);
    }
  }
  return violations;
}

describe("slot metadata and registry definitions declare labels as Text", () => {
  it("has no plain-string label-like field outside the allow-list", async () => {
    const violations = await findViolations();
    const unexpected = [...violations.keys()].filter((key) => !(key in ALLOWED)).toSorted();
    expect(unexpected).toEqual([]);
  });

  it("keeps the allow-list free of stale entries", async () => {
    const violations = await findViolations();
    const stale = Object.keys(ALLOWED).filter((key) => !violations.has(key));
    expect(stale).toEqual([]);
  });

  it("actually scans the slot metadata (the walk finds the known slots)", async () => {
    const files = await sourceFiles();
    const { slotCalls, declarations } = collect(files);
    expect(slotCalls.length).toBeGreaterThan(30);
    expect(declarations.has("RegistryDefinition")).toBe(true);
    expect(declarations.has("SystemTabMetadataBase")).toBe(true);
  });
});
