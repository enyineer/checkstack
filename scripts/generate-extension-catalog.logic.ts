/**
 * Pure logic of the extension catalog generator
 * (`scripts/generate-extension-catalog.ts`).
 *
 * Discovers every frontend slot (`createSlot(...)`) and every backend extension
 * point (`createExtensionPoint(...)`) bound to an exported const, statically,
 * with the TypeScript compiler API, and renders the reference pages plugin
 * authors (and the AI assistant, through the docs index) read.
 *
 * Everything here is deterministic: sorted output, no timestamps, no I/O.
 */

import ts from "typescript";
import { propertyOf } from "./lib/declared-ids";

export type DefinitionKind = "slot" | "extension-point";

/** One source file handed to the extractor. */
export interface CatalogSourceFile {
  /** Repo-relative path with forward slashes, e.g. `core/catalog-common/src/slots.ts`. */
  path: string;
  /** Owning package name, e.g. `@checkstack/catalog-common`. */
  packageName: string;
  text: string;
}

/** A member of an interface or object type (a context prop, a method, ...). */
export interface CatalogMember {
  name: string;
  /** The member as written, whitespace collapsed, without the trailing separator. */
  signature: string;
  /** First paragraph of the member's JSDoc, if it has one. */
  description?: string;
  /** True for a method or a property with a function type. */
  isMethod: boolean;
}

/** The members of a referenced or inline type, and where they came from. */
export interface CatalogTypeInfo {
  /** The type as written at the call site, whitespace collapsed. */
  text: string;
  /** Name of the interface / type alias the members come from. */
  declaredAs?: string;
  /** Package the declaration lives in. */
  declaredIn?: string;
  /** `extends` clause text of an interface, if any. */
  extendsText?: string;
  members: CatalogMember[];
  /** Names a value of this type has to set, inherited ones included. */
  required: string[];
}

export interface CatalogEntry {
  kind: DefinitionKind;
  /** The exported const's name. */
  name: string;
  /** The full id: `<pluginId>.<local id>`. */
  id: string;
  packageName: string;
  file: string;
  /** 1-based line, for error messages only: never rendered, so unrelated edits do not stale the catalog. */
  line: number;
  /** First paragraph of the const's JSDoc. */
  description: string;
  /**
   * The point hands out something to CALL, not something to contribute to: its
   * JSDoc carries `@calledAfterInit`, and the example says where to call it.
   */
  calledAfterInit?: boolean;
  /** Slot context type, or the extension point interface. */
  type?: CatalogTypeInfo;
  /** Slot metadata type (second type argument). */
  metadataType?: CatalogTypeInfo;
}

/** Something that makes the catalog unbuildable. */
export interface CatalogProblem {
  file: string;
  line: number;
  message: string;
}

export interface ExtractResult {
  entries: CatalogEntry[];
  problems: CatalogProblem[];
}

const CALL_KINDS: Readonly<Record<string, DefinitionKind>> = {
  createSlot: "slot",
  createExtensionPoint: "extension-point",
};

const DEFINITION_CALL_PATTERN = /\bcreate(?:Slot|ExtensionPoint)\b\s*[<(]/;

const collapse = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

/** Collapse whitespace and tidy the gaps a multi-line signature leaves behind. */
const tidySignature = (text: string): string =>
  collapse(text)
    .replaceAll(/([(<[]) /g, "$1")
    .replaceAll(/,? ([)\]])/g, "$1")
    .replace(/[;,]$/, "");

function scriptKindOf(path: string): ts.ScriptKind {
  return path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

function lineOf({
  sourceFile,
  node,
}: {
  sourceFile: ts.SourceFile;
  node: ts.Node;
}): number {
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  );
}

/**
 * Text of the last `/** ... *\/` comment directly in front of `node`, as
 * paragraphs (blank-line separated), `@tags` and everything after them dropped.
 */
export function leadingJsDocParagraphs({
  sourceFile,
  node,
}: {
  sourceFile: ts.SourceFile;
  node: ts.Node;
}): string[] {
  const text = sourceFile.text;
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  const jsDocRanges = ranges.filter((range) =>
    text.startsWith("/**", range.pos),
  );
  const range = jsDocRanges.at(-1);
  if (range === undefined) return [];

  const raw = text.slice(range.pos + 3, range.end - 2);
  const lines = raw
    .split("\n")
    .map((line) => line.replace(/^\s*\*? ?/, "").trimEnd());
  const body: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (line.trimStart().startsWith("```")) inFence = !inFence;
    if (!inFence && line.trimStart().startsWith("@")) break;
    body.push(line);
  }

  const paragraphs: string[] = [];
  let current: string[] = [];
  for (const line of body) {
    if (line.trim() === "") {
      if (current.length > 0) paragraphs.push(current.join(" "));
      current = [];
    } else {
      current.push(line.trim());
    }
  }
  if (current.length > 0) paragraphs.push(current.join(" "));
  return paragraphs.map((p) => renderLinks({ text: collapse(p) }));
}

/** Whether the JSDoc right before `node` carries `@<tag>`. */
function hasJsDocTag({
  sourceFile,
  node,
  tag,
}: {
  sourceFile: ts.SourceFile;
  node: ts.Node;
  tag: string;
}): boolean {
  const text = sourceFile.text;
  const range = (ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []).at(-1);
  return (
    range !== undefined &&
    text
      .slice(range.pos, range.end)
      .split("\n")
      .some((line) => line.replace(/^\s*\/?\*+ ?/, "").trim() === `@${tag}`)
  );
}

/** `{@link Foo}` / `{@link Foo | label}` -> `` `Foo` `` / `` `label` ``. */
export function renderLinks({ text }: { text: string }): string {
  // The target ends at its run's end, so the rest (`[|\s][^}]*`) cannot
  // overlap it; the label is the rest without its `\s*\|?\s*` separator.
  return text.replaceAll(
    /\{@link\s+([^}|\s]+)((?:[|\s][^}]*)?)\}/g,
    (_match, target: string, rest: string) => {
      const afterSpace = rest.trimStart();
      const label = (afterSpace.startsWith("|") ? afterSpace.slice(1) : afterSpace).trim();
      return `\`${label === "" ? target : label}\``;
    },
  );
}

/** First sentence of a paragraph (protects `e.g.` / `i.e.`). */
export function firstSentence({ text }: { text: string }): string {
  const protectedText = text
    .replaceAll("e.g.", "e\u0000g\u0000")
    .replaceAll("i.e.", "i\u0000e\u0000");
  const match = /^(.*?[.!?])(?=\s+[A-Z`]|$)/.exec(protectedText);
  const sentence = match?.[1] ?? protectedText;
  return sentence.replaceAll("\u0000", ".");
}

function exportedLocalNames({
  sourceFile,
}: {
  sourceFile: ts.SourceFile;
}): Set<string> {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier === undefined &&
      statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        names.add((element.propertyName ?? element.name).text);
      }
    }
  }
  return names;
}

function hasExportModifier({ node }: { node: ts.Node }): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

function stringLiteralValue({
  node,
}: {
  node: ts.Node | undefined;
}): string | undefined {
  if (
    node !== undefined &&
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
  ) {
    return node.text;
  }
  return undefined;
}

/**
 * Value of `const NAME = "literal"` (exported or not): looked up in the
 * defining file, then its package, then everywhere. Lets a slot id live in a
 * shared constant (`createSlot({ plugin, id: TOUR_CHAPTERS_SLOT_ID })`).
 */
function resolveStringConst({
  name,
  file,
  files,
}: {
  name: string;
  file: CatalogSourceFile;
  files: readonly CatalogSourceFile[];
}): string | undefined {
  const pattern = new RegExp(
    String.raw`\bconst\s+${name}\s*(?::\s*string\s*)?=\s*["'\x60]([^"'\x60$]+)["'\x60]\s*(?:as const)?\s*;`,
  );
  const ordered = [
    file,
    ...files.filter((f) => f !== file && f.packageName === file.packageName),
    ...files.filter((f) => f.packageName !== file.packageName),
  ];
  for (const candidate of ordered) {
    const match = pattern.exec(candidate.text);
    if (match?.[1] !== undefined) return match[1];
  }
  return;
}

/**
 * The plugin id behind the `plugin:` argument: `corePlugin`, an id
 * written out, or the metadata const, read from the file that declares it (this file, the package the const
 * is imported from, or its own package).
 */
function resolvePluginId({
  argument,
  sourceFile,
  file,
  files,
}: {
  argument: ts.Expression | undefined;
  sourceFile: ts.SourceFile;
  file: CatalogSourceFile;
  files: readonly CatalogSourceFile[];
}): string | undefined {
  if (argument === undefined) return undefined;
  if (!ts.isIdentifier(argument)) {
    return stringLiteralValue({
      node: propertyOf({ object: argument, name: "pluginId" }),
    });
  }
  if (argument.text === "corePlugin") return "core";
  const imported = sourceFile.statements.find(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) &&
      statement.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some(
        (element) => element.name.text === argument.text,
      ),
  );
  const from = stringLiteralValue({ node: imported?.moduleSpecifier });
  const packageName =
    from === undefined || from.startsWith(".") ? file.packageName : from;
  const pattern = new RegExp(
    String.raw`\bconst\s+${argument.text}\b[^;]*?\bpluginId:\s*"([^"]+)"`,
  );
  for (const candidate of files) {
    if (candidate.packageName !== packageName) continue;
    const match = pattern.exec(candidate.text);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

/** Index of interface / type alias declarations by name, across all files. */
interface TypeIndex {
  find(args: {
    name: string;
    fromPath: string;
    fromPackage: string;
  }): { node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration; file: CatalogSourceFile; sourceFile: ts.SourceFile } | undefined;
}

function createTypeIndex({
  files,
}: {
  files: readonly CatalogSourceFile[];
}): TypeIndex {
  const pathsByName = new Map<string, CatalogSourceFile[]>();
  for (const file of files) {
    for (const match of file.text.matchAll(
      /\b(?:interface|type)\s+([A-Z]\w*)/g,
    )) {
      const name = match[1];
      if (name === undefined) continue;
      const list = pathsByName.get(name) ?? [];
      if (!list.includes(file)) list.push(file);
      pathsByName.set(name, list);
    }
  }
  const parsed = new Map<string, ts.SourceFile>();
  const parse = (file: CatalogSourceFile): ts.SourceFile => {
    const cached = parsed.get(file.path);
    if (cached !== undefined) return cached;
    const sourceFile = ts.createSourceFile(
      file.path,
      file.text,
      ts.ScriptTarget.Latest,
      true,
      scriptKindOf(file.path),
    );
    parsed.set(file.path, sourceFile);
    return sourceFile;
  };

  const declarationIn = ({
    file,
    name,
  }: {
    file: CatalogSourceFile;
    name: string;
  }) => {
    const sourceFile = parse(file);
    for (const statement of sourceFile.statements) {
      if (
        (ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)) &&
        statement.name.text === name
      ) {
        return { node: statement, file, sourceFile };
      }
    }
    return;
  };

  return {
    find({ name, fromPath, fromPackage }) {
      const candidates = (pathsByName.get(name) ?? []).toSorted((a, b) =>
        a.path.localeCompare(b.path),
      );
      const ordered = [
        ...candidates.filter((file) => file.path === fromPath),
        ...candidates.filter(
          (file) => file.path !== fromPath && file.packageName === fromPackage,
        ),
        ...candidates.filter((file) => file.packageName !== fromPackage),
      ];
      for (const file of ordered) {
        const declaration = declarationIn({ file, name });
        if (declaration !== undefined) return declaration;
      }
      return;
    },
  };
}

function memberOf({
  member,
  sourceFile,
}: {
  member: ts.TypeElement;
  sourceFile: ts.SourceFile;
}): CatalogMember | undefined {
  if (member.name === undefined) return undefined;
  const name = member.name.getText(sourceFile);
  const isMethod =
    ts.isMethodSignature(member) ||
    (ts.isPropertySignature(member) &&
      member.type !== undefined &&
      ts.isFunctionTypeNode(member.type));
  const signature = tidySignature(member.getText(sourceFile));
  const description = leadingJsDocParagraphs({ sourceFile, node: member })[0];
  return {
    name,
    signature,
    isMethod,
    ...(description === undefined ? {} : { description }),
  };
}

function membersOfTypeElements({
  elements,
  sourceFile,
}: {
  elements: ts.NodeArray<ts.TypeElement>;
  sourceFile: ts.SourceFile;
}): CatalogMember[] {
  return elements
    .map((member) => memberOf({ member, sourceFile }))
    .filter((member): member is CatalogMember => member !== undefined);
}

/**
 * The fields a value of the type has to set: own, inherited and intersected
 * ones. Of a union, those of its first alternative.
 */
function requiredFields({
  typeNode,
  file,
  index,
}: {
  typeNode: ts.TypeNode;
  file: CatalogSourceFile;
  index: TypeIndex;
}): string[] {
  const requiredOf = (elements: ts.NodeArray<ts.TypeElement>): string[] =>
    elements.flatMap((member) =>
      member.name !== undefined &&
      member.questionToken === undefined &&
      ts.isIdentifier(member.name)
        ? [member.name.text]
        : [],
    );
  const named = (name: string): string[] => {
    const found = index.find({ name, fromPath: file.path, fromPackage: file.packageName });
    if (found === undefined) return [];
    const { node } = found;
    if (ts.isTypeAliasDeclaration(node)) {
      return requiredFields({ typeNode: node.type, file: found.file, index });
    }
    const inherited = (node.heritageClauses ?? []).flatMap((clause) =>
      clause.types.flatMap((type) =>
        requiredFields({ typeNode: type, file: found.file, index }),
      ),
    );
    return [...requiredOf(node.members), ...inherited];
  };
  if (ts.isParenthesizedTypeNode(typeNode)) {
    return requiredFields({ typeNode: typeNode.type, file, index });
  }
  if (ts.isTypeLiteralNode(typeNode)) return requiredOf(typeNode.members);
  if (ts.isIntersectionTypeNode(typeNode)) {
    return [
      ...new Set(
        typeNode.types.flatMap((type) => requiredFields({ typeNode: type, file, index })),
      ),
    ];
  }
  if (ts.isUnionTypeNode(typeNode)) {
    const [first] = typeNode.types;
    return first === undefined ? [] : requiredFields({ typeNode: first, file, index });
  }
  if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
    return named(typeNode.typeName.text);
  }
  if (ts.isExpressionWithTypeArguments(typeNode) && ts.isIdentifier(typeNode.expression)) {
    return named(typeNode.expression.text);
  }
  return [];
}

function describeType({
  typeNode,
  sourceFile,
  file,
  index,
}: {
  typeNode: ts.TypeNode;
  sourceFile: ts.SourceFile;
  file: CatalogSourceFile;
  index: TypeIndex;
}): CatalogTypeInfo {
  const text = collapse(typeNode.getText(sourceFile));
  const required = requiredFields({ typeNode, file, index });
  if (ts.isTypeLiteralNode(typeNode)) {
    return {
      text,
      required,
      members: membersOfTypeElements({
        elements: typeNode.members,
        sourceFile,
      }),
    };
  }
  if (
    ts.isTypeReferenceNode(typeNode) &&
    ts.isIdentifier(typeNode.typeName)
  ) {
    const found = index.find({
      name: typeNode.typeName.text,
      fromPath: file.path,
      fromPackage: file.packageName,
    });
    if (found !== undefined) {
      const { node, sourceFile: declarationFile } = found;
      const base = {
        text,
        required,
        declaredAs: node.name.text,
        declaredIn: found.file.packageName,
      };
      if (ts.isInterfaceDeclaration(node)) {
        const extendsText = node.heritageClauses
          ?.map((clause) => collapse(clause.getText(declarationFile)))
          .join(" ");
        return {
          ...base,
          ...(extendsText === undefined || extendsText === ""
            ? {}
            : { extendsText }),
          members: membersOfTypeElements({
            elements: node.members,
            sourceFile: declarationFile,
          }),
        };
      }
      if (ts.isTypeLiteralNode(node.type)) {
        return {
          ...base,
          members: membersOfTypeElements({
            elements: node.type.members,
            sourceFile: declarationFile,
          }),
        };
      }
      return { ...base, members: [] };
    }
  }
  return { text, required, members: [] };
}

/**
 * Finds every `createSlot` / `createExtensionPoint` definition bound to an
 * exported const. A definition without JSDoc, or with an id that is not a
 * string literal, is a problem: the catalog never renders a blank description.
 * A definition re-exported elsewhere (`export { X } from`) is reported once,
 * at the file that defines it.
 */
export function extractCatalog({
  files,
}: {
  files: readonly CatalogSourceFile[];
}): ExtractResult {
  const index = createTypeIndex({ files });
  const entries: CatalogEntry[] = [];
  const problems: CatalogProblem[] = [];

  for (const file of files) {
    if (!DEFINITION_CALL_PATTERN.test(file.text)) continue;
    const sourceFile = ts.createSourceFile(
      file.path,
      file.text,
      ts.ScriptTarget.Latest,
      true,
      scriptKindOf(file.path),
    );
    const exportedByList = exportedLocalNames({ sourceFile });

    for (const statement of sourceFile.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      const statementExported = hasExportModifier({ node: statement });
      for (const declaration of statement.declarationList.declarations) {
        if (
          !ts.isIdentifier(declaration.name) ||
          declaration.initializer === undefined ||
          !ts.isCallExpression(declaration.initializer) ||
          !ts.isIdentifier(declaration.initializer.expression)
        ) {
          continue;
        }
        const kind = CALL_KINDS[declaration.initializer.expression.text];
        if (kind === undefined) continue;
        const name = declaration.name.text;
        if (!statementExported && !exportedByList.has(name)) continue;

        const call = declaration.initializer;
        const line = lineOf({ sourceFile, node: declaration });
        const firstArgument = call.arguments[0];
        const idArgument = propertyOf({ object: firstArgument, name: "id" });
        const localId =
          stringLiteralValue({ node: idArgument }) ??
          (idArgument !== undefined && ts.isIdentifier(idArgument)
            ? resolveStringConst({ name: idArgument.text, file, files })
            : undefined);
        const pluginId = resolvePluginId({
          argument: propertyOf({ object: firstArgument, name: "plugin" }),
          sourceFile,
          file,
          files,
        });
        if (localId !== undefined && pluginId === undefined) {
          problems.push({
            file: file.path,
            line,
            message: `${name}: the plugin passed to ${declaration.initializer.expression.text}() must be a \`pluginMetadata\` the generator can read`,
          });
          continue;
        }
        const id = localId === undefined ? undefined : `${pluginId}.${localId}`;
        if (id === undefined) {
          problems.push({
            file: file.path,
            line,
            message: `${name}: the id passed to ${declaration.initializer.expression.text}() must be a string literal or a const bound to one`,
          });
          continue;
        }
        const paragraphs = leadingJsDocParagraphs({
          sourceFile,
          node: statement,
        });
        const description = paragraphs[0];
        if (description === undefined || description === "") {
          problems.push({
            file: file.path,
            line,
            message: `${name} ("${id}") has no JSDoc: describe what it is for in one sentence`,
          });
          continue;
        }

        const typeArguments = call.typeArguments ?? [];
        const [typeNode, metadataNode] = typeArguments;
        entries.push({
          kind,
          name,
          id,
          packageName: file.packageName,
          file: file.path,
          line,
          description,
          ...(hasJsDocTag({ sourceFile, node: statement, tag: "calledAfterInit" })
            ? { calledAfterInit: true }
            : {}),
          ...(typeNode === undefined
            ? {}
            : {
                type: describeType({ typeNode, sourceFile, file, index }),
              }),
          ...(metadataNode === undefined
            ? {}
            : {
                metadataType: describeType({
                  typeNode: metadataNode,
                  sourceFile,
                  file,
                  index,
                }),
              }),
        });
      }
    }
  }

  const seen = new Map<string, CatalogEntry>();
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.id}`;
    const previous = seen.get(key);
    if (previous !== undefined) {
      problems.push({
        file: entry.file,
        line: entry.line,
        message: `${entry.name}: ${entry.kind} id "${entry.id}" is already defined by ${previous.name} at ${previous.file}:${previous.line}`,
      });
    }
    seen.set(key, entry);
  }

  return {
    entries: entries.toSorted(compareEntries),
    problems: problems.toSorted(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
    ),
  };
}

/** Plugin a package belongs to: `@checkstack/catalog-common` -> `catalog`. */
export function groupOfPackage({ packageName }: { packageName: string }): string {
  const bare = packageName.replace(/^@checkstack\//, "");
  return bare.replace(/-(common|frontend|backend)$/, "");
}

function compareEntries(a: CatalogEntry, b: CatalogEntry): number {
  const groupA = groupOfPackage({ packageName: a.packageName });
  const groupB = groupOfPackage({ packageName: b.packageName });
  return (
    groupA.localeCompare(groupB) ||
    a.kind.localeCompare(b.kind) ||
    a.id.localeCompare(b.id) ||
    a.name.localeCompare(b.name)
  );
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** Generated pages live here, relative to `docs/src/content/docs/`. */
export const CATALOG_INDEX_PAGE = "developer-guide/reference/extension-catalog.md";
export const CATALOG_PAGE_DIR = "developer-guide/reference/extension-catalog";

/**
 * Per-page budget: the docs index truncates a page at 24 KB (see
 * `DOCS_CONTENT_MAX_BYTES` in `scripts/generate-docs-index.ts`). A catalog page
 * over this would be cut off for the AI assistant, so the generator fails.
 */
export const CATALOG_PAGE_MAX_BYTES = 22 * 1024;

/** Escape prose for a Markdown (not MDX) page: `<`, `|` and `*`-free text outside code spans. */
export function escapeProse({ text }: { text: string }): string {
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll("|", String.raw`\|`),
    )
    .join("");
}

const PAGE_PATH = "/checkstack/developer-guide/reference/extension-catalog";

function pageSlug({ group }: { group: string }): string {
  return group.replaceAll(/[^a-z0-9-]/gi, "-").toLowerCase();
}

function frontmatter({
  title,
  description,
}: {
  title: string;
  description: string;
}): string {
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\n---\n`;
}

function renderMembersBlock({
  info,
  label,
}: {
  info: CatalogTypeInfo;
  label: string;
}): string[] {
  if (info.members.length === 0) return [];
  const heading =
    info.declaredAs === undefined
      ? label
      : `${label} (\`${info.declaredAs}\`${
          info.extendsText === undefined ? "" : `, ${info.extendsText}`
        })`;
  const lines = ["", `${heading}:`, "", "```ts"];
  for (const member of info.members) {
    if (member.description !== undefined) {
      lines.push(`/** ${member.description} */`);
    }
    lines.push(`${member.signature};`);
  }
  lines.push("```");
  return lines;
}

/** The `// props:` hint of a slot example, derived from the context type. */
function contextHint({ entry }: { entry: CatalogEntry }): string {
  const text = entry.type?.text;
  if (text === undefined || text === "undefined") {
    return "renders without props";
  }
  if (text.length <= 70 && !text.includes("\n")) return `props: ${text}`;
  return "props: the context type above";
}

/**
 * The `metadata` line of a slot example. It names the fields an extension must
 * set, so the example does not look complete when it is not.
 */
function metadataHint({ type }: { type: CatalogTypeInfo }): string {
  const name = type.text.length <= 60 ? type.text : "the metadata type above";
  return type.required.length > 0
    ? `  metadata: { ${type.required.join(", ")} }, // required fields of ${name}`
    : `  // metadata: { ... } is optional (${name})`;
}

export function renderUsageExample({ entry }: { entry: CatalogEntry }): string {
  if (entry.kind === "slot") {
    const hasMetadata =
      entry.metadataType !== undefined && entry.metadataType.text !== "undefined";
    const lines = [
      "```tsx",
      `import { extensionScope } from "@checkstack/frontend-api";`,
      `import { ${entry.name} } from "${entry.packageName}";`,
      "",
      "const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id",
      "",
      "// in createFrontendPlugin({ extensions: [...] })",
      `ext.slot(${entry.name}, {`,
      `  id: "<what-it-adds>",`,
      `  component: MyComponent, // ${contextHint({ entry })}`,
    ];
    if (hasMetadata && entry.metadataType) {
      lines.push(metadataHint({ type: entry.metadataType }));
    }
    lines.push("});", "```");
    return lines.join("\n");
  }

  const method = entry.type?.members.find((member) => member.isMethod);
  const lines = [
    "```ts",
    `import { ${entry.name} } from "${entry.packageName}";`,
    "",
    // Contributions go in `init`: the loader refuses `getExtensionPoint` while
    // `register()` itself runs (see plugin-loader.ts).
    ...(entry.calledAfterInit
      ? [
          "// in a handler, a job or afterPluginsReady: the owner answers once it has started",
        ]
      : [
          "// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })",
          "// (never in register() itself: getExtensionPoint is refused there)",
        ]),
  ];
  if (method === undefined) {
    lines.push(
      `const point = env.getExtensionPoint(${entry.name});`,
      "// read the interface above for what to call on it",
    );
  } else {
    const { names, text } = parametersOf({ method });
    lines.push(
      `env.getExtensionPoint(${entry.name}).${method.name}(${names.join(", ")});${text === "" ? "" : ` // ${text}`}`,
    );
  }
  lines.push("```");
  return lines.join("\n");
}

/** The parameters of a method: their names, and their text when it is short. */
function parametersOf({ method }: { method: CatalogMember }): { names: string[]; text: string } {
  const source = ts.createSourceFile(
    "member.ts",
    `interface Point { ${method.signature} }`,
    ts.ScriptTarget.Latest,
    true,
  );
  const [statement] = source.statements;
  const member =
    statement !== undefined && ts.isInterfaceDeclaration(statement)
      ? statement.members[0]
      : undefined;
  const signature =
    member !== undefined && ts.isPropertySignature(member) ? member.type : member;
  const parameters =
    signature !== undefined &&
    (ts.isMethodSignature(signature) || ts.isFunctionTypeNode(signature))
      ? [...signature.parameters]
      : [];
  const names = parameters.map((parameter) =>
    // A destructured object has no name of its own.
    ts.isIdentifier(parameter.name) ? parameter.name.text : "input",
  );
  const text = parameters.map((parameter) => collapse(parameter.getText(source))).join(", ");
  return { names, text: text.length > 90 ? "see the signature above" : text };
}

function renderEntry({ entry }: { entry: CatalogEntry }): string {
  const lines = [
    `### \`${entry.id}\``,
    "",
    escapeProse({ text: entry.description }),
    "",
    `- Export: \`${entry.name}\` from \`${entry.packageName}\``,
    `- Defined in: \`${entry.file}\``,
  ];
  if (entry.type !== undefined) {
    lines.push(
      `- ${entry.kind === "slot" ? "Context" : "Interface"}: \`${entry.type.text}\``,
    );
  }
  if (entry.metadataType !== undefined && entry.metadataType.text !== "undefined") {
    lines.push(`- Metadata: \`${entry.metadataType.text}\``);
  }
  if (entry.type !== undefined) {
    lines.push(
      ...renderMembersBlock({
        info: entry.type,
        label: entry.kind === "slot" ? "Context" : "Interface",
      }),
    );
  }
  if (entry.metadataType !== undefined && entry.metadataType.text !== "undefined") {
    lines.push(
      ...renderMembersBlock({ info: entry.metadataType, label: "Metadata" }),
    );
  }
  lines.push("", "Usage:", "", renderUsageExample({ entry }));
  return lines.join("\n");
}

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/**
 * Greedily pack `blocks` (in order) into pages whose body, including the
 * `overheadBytes` of its page chrome, stays within `maxBytes`. A single block
 * larger than the budget still gets its own page (the size check then reports
 * it: shrink the entry, do not hide it). At least one page is returned.
 */
export function packBlocks({
  blocks,
  overheadBytes,
  maxBytes,
}: {
  blocks: readonly string[];
  overheadBytes: number;
  maxBytes: number;
}): string[][] {
  const pages: string[][] = [];
  let current: string[] = [];
  let used = overheadBytes;
  for (const block of blocks) {
    const size = byteLength(block) + 2;
    if (current.length > 0 && used + size > maxBytes) {
      pages.push(current);
      current = [];
      used = overheadBytes;
    }
    current.push(block);
    used += size;
  }
  if (current.length > 0 || pages.length === 0) pages.push(current);
  return pages;
}

/** Slug of page `part` (1-based) of `base`: part 1 keeps the plain name. */
function partSlug({ base, part }: { base: string; part: number }): string {
  return part === 1 ? base : `${base}-part-${part}`;
}

const pageFile = ({ slug }: { slug: string }): string =>
  `${CATALOG_PAGE_DIR}/${slug}.md`;

/** Headroom for the frontmatter, intro and part-navigation lines of a page. */
const PAGE_CHROME_BYTES = 1400;

/** The "other parts of this page" line a split page carries. */
function partsNav({
  base,
  parts,
  current,
}: {
  base: string;
  parts: number;
  current: number;
}): string[] {
  if (parts === 1) return [];
  const links = Array.from({ length: parts }, (_, index) => {
    const part = index + 1;
    return part === current
      ? `part ${part}`
      : `[part ${part}](${PAGE_PATH}/${partSlug({ base, part })}/)`;
  });
  return ["", `This page is split to stay small. All parts: ${links.join(", ")}.`];
}

/**
 * Rendered pages keyed by path relative to `docs/src/content/docs/`.
 *
 * Every page stays within `maxBytes` (the docs index truncates larger pages):
 * a plugin whose entries do not fit on one page is split into parts
 * (`<plugin>`, `<plugin>-part-2`, ...), and the index is a short hub that links
 * the plugin pages and the per-kind listings (`all-slots`,
 * `all-extension-points`, themselves split into parts when they grow).
 */
export function renderCatalogPages({
  entries,
  maxBytes = CATALOG_PAGE_MAX_BYTES,
}: {
  entries: readonly CatalogEntry[];
  maxBytes?: number;
}): Map<string, string> {
  const pages = new Map<string, string>();
  const groups = new Map<string, CatalogEntry[]>();
  for (const entry of entries) {
    const group = groupOfPackage({ packageName: entry.packageName });
    const list = groups.get(group) ?? [];
    list.push(entry);
    groups.set(group, list);
  }
  const sortedGroups = [...groups.keys()].toSorted();
  /** Plugin slug -> the page slugs of its parts. */
  const groupPages = new Map<string, string[]>();
  /** Listing base -> how many parts it was split into. */
  const listingParts = new Map<string, number>();

  for (const group of sortedGroups) {
    const groupEntries = groups.get(group) ?? [];
    const base = pageSlug({ group });
    const packages = [
      ...new Set(groupEntries.map((e) => e.packageName)),
    ].toSorted();
    // Slots first, then extension points; each entry is one block tagged with
    // the section heading it belongs under.
    const blocks = [
      ...groupEntries
        .filter((e) => e.kind === "slot")
        .map((entry) => ({ kind: "slot" as const, text: renderEntry({ entry }) })),
      ...groupEntries
        .filter((e) => e.kind === "extension-point")
        .map((entry) => ({
          kind: "extension-point" as const,
          text: renderEntry({ entry }),
        })),
    ];
    const packed = packBlocks({
      blocks: blocks.map((block) => block.text),
      overheadBytes: PAGE_CHROME_BYTES,
      maxBytes,
    });
    let cursor = 0;
    const slugs: string[] = [];
    for (const [index, texts] of packed.entries()) {
      const part = index + 1;
      const slug = partSlug({ base, part });
      slugs.push(slug);
      const slice = blocks.slice(cursor, cursor + texts.length);
      cursor += texts.length;
      const title =
        packed.length === 1
          ? `Extension catalog: ${group}`
          : `Extension catalog: ${group} (part ${part} of ${packed.length})`;
      const body = [
        frontmatter({
          title,
          description: `Slots and extension points defined by the ${group} plugin: ids, contexts, interfaces and usage examples.`,
        }),
        `Slots and extension points owned by ${packages.map((p) => `\`${p}\``).join(", ")}. This page is generated from the source; see the [extension catalog](${PAGE_PATH}/) for all plugins.`,
        ...partsNav({ base, parts: packed.length, current: part }),
      ];
      for (const [kind, heading] of [
        ["slot", "Frontend slots"],
        ["extension-point", "Backend extension points"],
      ] as const) {
        const ofKind = slice.filter((block) => block.kind === kind);
        if (ofKind.length === 0) continue;
        body.push(
          "",
          `## ${heading}`,
          "",
          ofKind.map((block) => block.text).join("\n\n"),
        );
      }
      pages.set(pageFile({ slug }), `${body.join("\n")}\n`);
    }
    groupPages.set(base, slugs);
  }

  // Per-kind listings: one line per definition, headed by its plugin.
  const listingBases = [
    {
      base: "all-slots",
      kind: "slot" as const,
      title: "Frontend slots",
      label: "frontend slot",
    },
    {
      base: "all-extension-points",
      kind: "extension-point" as const,
      title: "Backend extension points",
      label: "backend extension point",
    },
  ];
  for (const listing of listingBases) {
    if (groupPages.has(listing.base)) {
      throw new Error(
        `a plugin named "${listing.base}" collides with the catalog listing page`,
      );
    }
    // One block per plugin: its heading (linking every part of the plugin) and
    // the one-line entries. A listing splits BETWEEN plugins; a single plugin's
    // one-liners are tiny, and if they ever outgrow a page the size check names it.
    const blocks: string[] = [];
    for (const group of sortedGroups) {
      const ofKind = (groups.get(group) ?? []).filter(
        (entry) => entry.kind === listing.kind,
      );
      if (ofKind.length === 0) continue;
      const slugs = groupPages.get(pageSlug({ group })) ?? [];
      const links = slugs
        .map((slug, index) =>
          slugs.length === 1
            ? `[${group}](${PAGE_PATH}/${slug}/)`
            : `[${group}, part ${index + 1}](${PAGE_PATH}/${slug}/)`,
        )
        .join(" · ");
      blocks.push(
        [
          `### ${links}`,
          "",
          ...ofKind.map(
            (entry) =>
              `- \`${entry.id}\` (\`${entry.packageName}\`): ${escapeProse({ text: firstSentence({ text: entry.description }) })}`,
          ),
        ].join("\n"),
      );
    }
    const packed = packBlocks({ blocks, overheadBytes: PAGE_CHROME_BYTES, maxBytes });
    for (const [index, texts] of packed.entries()) {
      const part = index + 1;
      const title =
        packed.length === 1
          ? `Extension catalog: all ${listing.label}s`
          : `Extension catalog: all ${listing.label}s (part ${part} of ${packed.length})`;
      const body = [
        frontmatter({
          title,
          description: `Every ${listing.label} in Checkstack with its id, owning package and a one-line description, linked to the plugin page.`,
        }),
        `Every ${listing.label}, grouped by plugin. Each plugin heading links to the page with the full definition and a usage example. See the [extension catalog](${PAGE_PATH}/) for the overview.`,
        ...partsNav({ base: listing.base, parts: packed.length, current: part }),
        "",
        texts.join("\n\n"),
      ];
      pages.set(
        pageFile({ slug: partSlug({ base: listing.base, part }) }),
        `${body.join("\n")}\n`,
      );
    }
    listingParts.set(listing.base, packed.length);
  }

  const indexLines = [
    frontmatter({
      title: "Extension catalog",
      description:
        "Every frontend slot and backend extension point in Checkstack: id, owning package, context or interface, and where to find a usage example.",
    }),
    "Every place a plugin can plug into Checkstack. Frontend **slots** are filled with React components (`createSlotExtension`); backend **extension points** are filled in a plugin's `register(env)` (`env.getExtensionPoint(...)`). This catalog is generated from the source by `bun run generate:extension-catalog`, so it always matches the code. Each plugin has its own page with the full context or interface, the owning file and a usage example.",
    "",
    "See [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) and [Backend plugins](/checkstack/developer-guide/backend/plugins/) for how plugins are structured.",
    "",
    "## Listings",
    "",
  ];
  for (const listing of listingBases) {
    const parts = listingParts.get(listing.base) ?? 1;
    const count = entries.filter((e) => e.kind === listing.kind).length;
    const links = Array.from({ length: parts }, (_, index) =>
      parts === 1
        ? `[${listing.title}](${PAGE_PATH}/${listing.base}/)`
        : `[${listing.title}, part ${index + 1}](${PAGE_PATH}/${partSlug({ base: listing.base, part: index + 1 })}/)`,
    );
    indexLines.push(`- ${links.join(" · ")}: ${count} definition${count === 1 ? "" : "s"}, one line each.`);
  }
  indexLines.push("", "## Plugins", "");
  for (const group of sortedGroups) {
    const groupEntries = groups.get(group) ?? [];
    const slots = groupEntries.filter((e) => e.kind === "slot").length;
    const points = groupEntries.length - slots;
    const slugs = groupPages.get(pageSlug({ group })) ?? [];
    const links = slugs
      .map((slug, index) =>
        slugs.length === 1
          ? `[${group}](${PAGE_PATH}/${slug}/)`
          : `[${group}, part ${index + 1}](${PAGE_PATH}/${slug}/)`,
      )
      .join(" · ");
    indexLines.push(
      `- ${links}: ${slots} slot${slots === 1 ? "" : "s"}, ${points} extension point${points === 1 ? "" : "s"}`,
    );
  }
  pages.set(CATALOG_INDEX_PAGE, `${indexLines.join("\n")}\n`);
  return pages;
}

/** Pages whose bytes exceed the docs-index per-page budget. */
export function oversizedPages({
  pages,
}: {
  pages: ReadonlyMap<string, string>;
}): { path: string; bytes: number }[] {
  return [...pages.entries()]
    .map(([path, content]) => ({
      path,
      bytes: new TextEncoder().encode(content).length,
    }))
    .filter((page) => page.bytes > CATALOG_PAGE_MAX_BYTES)
    .toSorted((a, b) => a.path.localeCompare(b.path));
}
