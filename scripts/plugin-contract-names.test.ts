import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Guard: one word per concept in everything a plugin registers.
 *
 * It reads the types behind every extension point and every slot (the argument
 * of each `register`, the metadata of each slot) and holds them to the naming
 * table in the developer guide (`backend/registries.md`, "Names"). There is no
 * list of exceptions: a new contract that calls its display name `title` or
 * sorts by `priority` fails here, before a release freezes the word.
 */
const ROOT = path.join(import.meta.dir, "..");

const SOURCES = [
  ...new Bun.Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
]
  .filter((file) => !/\.(test|stories)\.tsx?$|\/generated\//.test(file))
  .filter((file) =>
    /create(?:SingleOwner)?ExtensionPoint<|createSlot</.test(
      readFileSync(path.join(ROOT, file), "utf8"),
    ),
  );

/** Words another contract already has a word for, and that word. */
const REPLACED_BY: Record<string, string> = {
  name: "label",
  displayName: "label",
  kindLabel: "label",
  iconName: "icon",
  title: "label (or `SlotHeading` when the slot draws it as a heading)",
  priority: "order (ascending) or precedence (highest wins)",
  rank: "order (ascending) or precedence (highest wins)",
  weight: "order (ascending) or precedence (highest wins)",
  sortOrder: "order",
  featured: "featuredOrder",
  readGate: "gate",
  default: "isDefault",
  test: "testConnection",
  testDraft: "testConnection",
};

/**
 * One registration can carry a list of definitions; their members are read too.
 * Any other list is data of the definition (a stored assertion, an environment
 * variable), whose words belong to what it describes.
 */
const LISTS_OF_DEFINITIONS = new Set(["commands", "providers", "templates"]);

/** A handle that only takes a contribution back: the host does that on uninstall. */
const WITHDRAWS = /^(dispose|deregister\w*|unregister\w*)$/;

const program = ts.createProgram(
  SOURCES.map((file) => path.join(ROOT, file)),
  {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    types: ["bun"],
    typeRoots: [path.join(ROOT, "node_modules/@types")],
  },
);
const checker = program.getTypeChecker();

interface Shape {
  /** `automation.trigger.register` or `core.dashboard.widget`. */
  where: string;
  kind: "contribution" | "slot";
  type: ts.Type;
}

const shapes: Shape[] = [];
const pointIds: string[] = [];
const withdrawing: string[] = [];
const unread: string[] = [];

/** The members of a type, over every member of a union. */
function membersOf({ type }: { type: ts.Type }): ts.Symbol[] {
  return (type.isUnion() ? type.types : [type]).flatMap((member) =>
    member.getFlags() & ts.TypeFlags.Object ||
    member.getFlags() & ts.TypeFlags.Intersection
      ? checker.getPropertiesOfType(member)
      : [],
  );
}

function literalId({ call }: { call: ts.CallExpression }): string | undefined {
  const [options] = call.arguments;
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  for (const property of options.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      property.name.getText() === "id" &&
      ts.isStringLiteral(property.initializer)
    ) {
      return property.initializer.text;
    }
  }
  return undefined;
}

function readPoint({ call, file }: { call: ts.CallExpression; file: string }) {
  const id = literalId({ call });
  const [contract] = call.typeArguments ?? [];
  if (!id || !contract) {
    unread.push(file);
    return;
  }
  pointIds.push(id);
  for (const method of checker.getPropertiesOfType(
    checker.getTypeFromTypeNode(contract),
  )) {
    for (const signature of checker
      .getTypeOfSymbol(method)
      .getCallSignatures()) {
      const where = `${file}: ${id}.${method.name}`;
      for (const parameter of signature.parameters) {
        shapes.push({
          where,
          kind: "contribution",
          type: checker.getTypeOfSymbol(parameter),
        });
      }
      // `on<Change>` subscribes; it contributes nothing, so it may hand back
      // the function that ends the subscription.
      if (/^on[A-Z]/.test(method.name)) continue;
      const returned = signature.getReturnType();
      if (
        returned.getCallSignatures().length > 0 ||
        membersOf({ type: returned }).some((member) =>
          WITHDRAWS.test(member.name),
        )
      ) {
        withdrawing.push(`${where} -> ${checker.typeToString(returned)}`);
      }
    }
  }
}

for (const file of SOURCES) {
  const source = program.getSourceFile(path.join(ROOT, file));
  if (!source) throw new Error(`cannot load ${file}`);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const callee = node.expression.text;
      if (/^create(SingleOwner)?ExtensionPoint$/.test(callee)) {
        readPoint({ call: node, file });
      } else if (callee === "createSlot" && node.typeArguments?.[1]) {
        shapes.push({
          where: `${file}: slot ${literalId({ call: node }) ?? "?"}`,
          kind: "slot",
          type: checker.getTypeFromTypeNode(node.typeArguments[1]),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

/** Is the `title` the one `SlotHeading` declares? */
function isSlotHeading({ member }: { member: ts.Symbol }): boolean {
  return (member.declarations ?? []).some(
    (declaration) =>
      ts.isInterfaceDeclaration(declaration.parent) &&
      declaration.parent.name.text === "SlotHeading",
  );
}

/** Is the text written for the model (`ModelText`), which nobody translates? */
function isModelText({ member }: { member: ts.Symbol }): boolean {
  return (member.declarations ?? []).some(
    (declaration) =>
      ts.isPropertySignature(declaration) &&
      declaration.type?.getText() === "ModelText",
  );
}

/** The item type of a list member. */
function listItemOf({ type }: { type: ts.Type }): ts.Type | undefined {
  const list = checker.getNonNullableType(type);
  return checker.isArrayType(list)
    ? checker.getTypeArguments(list as ts.TypeReference)[0]
    : undefined;
}

function problemsOf({ where, kind, type }: Shape): string[] {
  const members = membersOf({ type });
  const names = new Set(members.map((member) => member.name));
  return members.flatMap((member) => {
    const item = listItemOf({ type: checker.getTypeOfSymbol(member) });
    if (item && LISTS_OF_DEFINITIONS.has(member.name)) {
      return problemsOf({ where: `${where}.${member.name}[]`, kind, type: item });
    }
    const at = `${where}: ${member.name}`;
    const memberType = checker.getTypeOfSymbol(member);
    const optional = (member.flags & ts.SymbolFlags.Optional) !== 0;
    const replacement = Object.hasOwn(REPLACED_BY, member.name)
      ? REPLACED_BY[member.name]
      : undefined;
    if (
      replacement &&
      !(kind === "slot" && member.name === "title" && isSlotHeading({ member }))
    ) {
      return [`${at} is called ${replacement}`];
    }
    if (member.name === "label" || member.name === "description") {
      const written = checker.typeToString(checker.getNonNullableType(memberType));
      return written === "string" && !isModelText({ member })
        ? [`${at} is a Text, not a string`]
        : [];
    }
    if (member.name === "order" || member.name === "precedence") {
      const number = checker.typeToString(checker.getNonNullableType(memberType));
      return optional && number === "number"
        ? []
        : [`${at} is an optional number, not ${optional ? number : "required"}`];
    }
    const stem = /^(\w+)Schema$/.exec(member.name)?.[1];
    // A `dto` is computed for the reader and never stored: nothing to migrate.
    if (stem && stem !== "dto" && (names.has(`${stem}Version`) || names.has(`${stem}Migrations`))) {
      return [`${at} and its version are one \`${stem}: Versioned\``];
    }
    return [];
  });
}

describe("names in the plugin contracts", () => {
  it("reads every extension point and slot", () => {
    expect(unread).toEqual([]);
    expect(pointIds.length).toBeGreaterThan(60);
    expect(shapes.filter(({ kind }) => kind === "slot").length).toBeGreaterThan(25);
  });

  it("uses the one word of each concept", () => {
    expect([...new Set(shapes.flatMap((shape) => problemsOf(shape)))]).toEqual([]);
  });

  it("returns nothing from register, or a handle that does more than withdraw", () => {
    expect(withdrawing).toEqual([]);
  });

  it("names a point with one singular camelCase noun", () => {
    expect(
      pointIds.filter((id) => !/^[a-z][a-zA-Z0-9]*$/.test(id) || /[^s]s$/.test(id)),
    ).toEqual([]);
  });

  it("calls the own id of a contribution `id`", () => {
    // Words the author does not choose: a fixed signal name, a GitOps `kind`,
    // an entity `kind` (an `EntityType` reference) and a URL path.
    const natural = new Set(["signal", "kind", "pathPrefix"]);
    const keys = SOURCES.flatMap((file) =>
      [
        ...readFileSync(path.join(ROOT, file), "utf8").matchAll(/idAt: "([^"]+)"/g),
      ].map((match) => ({ file, key: match[1]!.split(".").at(-1)! })),
    );
    expect(keys.length).toBeGreaterThan(3);
    expect(keys.filter(({ key }) => key !== "id" && !natural.has(key))).toEqual([]);
  });
});
