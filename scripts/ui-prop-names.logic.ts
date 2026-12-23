import path from "node:path";
import ts from "typescript";

/**
 * Reads what `@checkstack/ui` exports (components, their `...Props` types and
 * the arguments of its hooks) and reports every prop that breaks the kit's
 * naming rules. Only props the kit declares itself count: `Input` or `Button`
 * pass the attributes of the DOM on under their DOM names.
 *
 * The rules are listed for people in
 * `docs/src/content/docs/developer-guide/frontend/ui-kit.md`.
 */

export interface PropNameHit {
  /** "SettingsForm.saving" */
  prop: string;
  /** What is wrong and what to write instead. */
  problem: string;
}

/** The one list of tones, see `core/ui/src/components/tone.ts`. */
const TONES = new Set(["neutral", "muted", "info", "success", "warning", "danger"]);
/** Other words for a tone. They belong in a `tone`, spelled as above. */
const TONE_SYNONYMS = new Set(["ok", "warn", "error", "success", "warning", "info", "danger", "good", "bad"]);
const SIZES = new Set(["xs", "sm", "md", "lg", "xl", "full"]);
/** Size names that are no step of a scale: a button around an icon or in a sentence, a place for a number. */
const SIZE_SHAPES = new Set(["icon", "inline", "card", "kpi", "wall"]);

/** Old or foreign words, and the word the kit uses. */
const RENAMED: Readonly<Record<string, string>> = {
  isLoading: "`pending` (an action runs) or `loading` (data is read)",
  isPending: "`pending`",
  isSubmitting: "`pending`",
  submitting: "`pending`",
  saving: "`pending`",
  busy: "`pending`",
  running: "`pending`",
  isOpen: "`open`",
  confirmText: "`confirmLabel`",
  cancelText: "`cancelLabel`",
  loadingText: "`pendingLabel`",
  runningLabel: "`pendingLabel`",
  srLabel: "`ariaLabel`",
  accessibleLabel: "`ariaLabel`",
  allowDeselect: "`mode=\"optional\"`",
  collapsible: "`mode=\"optional\"`",
  multiple: "`mode=\"multiple\"`",
  values: "`value`",
  onValuesChange: "`onValueChange`",
  onTabChange: "`onValueChange`",
  level: "`headingLevel`",
  sentiment: "`tone`",
};

/** Words with a second, fine meaning: chart data, a card that folds. Only next to a choice are they wrong. */
const WRONG_NEXT_TO_A_CHOICE = new Set(["values", "collapsible"]);

const isRenamed = ({ name, siblings }: { name: string; siblings: ReadonlySet<string> }): boolean =>
  Object.hasOwn(RENAMED, name) &&
  (!WRONG_NEXT_TO_A_CHOICE.has(name) || siblings.has("onValuesChange") || siblings.has("onValueChange"));

/** An icon is an SVG element: its props are the attributes of the DOM. */
function isIconProp(declaration: ts.Declaration): boolean {
  for (let at: ts.Node | undefined = declaration; at; at = at.parent) {
    if (ts.isTypeAliasDeclaration(at)) return at.name.text === "IconComponent";
  }
  return false;
}

const partsOf = (type: ts.Type): ts.Type[] => (type.isUnion() ? type.types : [type]);

const wordsOf = (type: ts.Type): string[] =>
  partsOf(type).flatMap((part) => (part.isStringLiteral() ? [part.value] : []));

const isUndefined = (type: ts.Type): boolean => (type.flags & ts.TypeFlags.Undefined) !== 0;

class PropWalk {
  readonly hits: PropNameHit[] = [];
  readonly checked = new Set<string>();
  readonly #seen = new Set<ts.Type>();

  constructor(
    readonly checker: ts.TypeChecker,
    readonly isOwn: (file: string) => boolean,
  ) {}

  #ownDeclaration(symbol: ts.Symbol): ts.Declaration | undefined {
    return symbol.declarations?.find(
      (declaration) => this.isOwn(declaration.getSourceFile().fileName) && !isIconProp(declaration),
    );
  }

  #hit(prop: string, problem: string): void {
    this.hits.push({ prop, problem });
  }

  /** Something the caller passes in: check its props, and what its callbacks take. */
  visitInput({ type, owner }: { type: ts.Type; owner: string }): void {
    for (const part of partsOf(this.checker.getNonNullableType(type))) this.#visitObject({ type: part, owner });
  }

  #visitObject({ type, owner }: { type: ts.Type; owner: string }): void {
    if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || this.#seen.has(type)) return;
    this.#seen.add(type);
    if (this.checker.isArrayType(type) || this.checker.isTupleType(type)) {
      for (const item of this.checker.getTypeArguments(type as ts.TypeReference)) this.visitInput({ type: item, owner });
      return;
    }
    for (const signature of type.getCallSignatures()) {
      for (const parameter of signature.getParameters()) {
        this.visitInput({ type: this.checker.getTypeOfSymbol(parameter), owner });
      }
    }
    const own = type.getProperties().filter((symbol) => this.#ownDeclaration(symbol));
    const siblings = new Set(own.map((symbol) => symbol.name));
    for (const symbol of own) {
      const propType = this.checker.getTypeOfSymbol(symbol);
      const prop = `${owner}.${symbol.name}`;
      this.checked.add(prop);
      this.#check({ symbol, propType, prop, siblings });
      this.visitInput({ type: propType, owner: prop });
    }
  }

  #check({
    symbol,
    propType,
    prop,
    siblings,
  }: {
    symbol: ts.Symbol;
    propType: ts.Type;
    prop: string;
    siblings: ReadonlySet<string>;
  }): void {
    const { name } = symbol;
    const words = wordsOf(propType);
    const optional = (symbol.flags & ts.SymbolFlags.Optional) !== 0;

    if (name.startsWith("aria-")) {
      const camel = { "aria-labelledby": "ariaLabelledBy", "aria-describedby": "ariaDescribedBy" }[name] ?? "ariaLabel";
      this.#hit(prop, `write \`${camel}\``);
    }
    if (isRenamed({ name, siblings })) this.#hit(prop, `write ${RENAMED[name]}`);
    if (name === "onClose" && siblings.has("open")) this.#hit(prop, "write `onOpenChange`");
    if (name === "message" && siblings.has("open")) this.#hit(prop, "write `description`");
    if (name === "as" && words.some((word) => /^h[1-6]$/.test(word))) this.#hit(prop, "write `headingLevel`");

    if (/^(?:tone|.*Tone)$/.test(name) && !name.startsWith("on")) {
      const foreign = words.filter((word) => !TONES.has(word));
      if (foreign.length > 0) this.#hit(prop, `not a \`Tone\`: ${foreign.join(", ")}`);
    }
    if (name === "variant" && words.some((word) => TONE_SYNONYMS.has(word))) {
      this.#hit(prop, "a variant that says good, bad or warning is a `tone`");
    }
    if (/^(?:size|controlSize)$/.test(name)) {
      const foreign = words.filter((word) => !SIZES.has(word) && !SIZE_SHAPES.has(word));
      if (foreign.length > 0) this.#hit(prop, `not a size: ${foreign.join(", ")} (the normal size is \`md\`)`);
    }

    if (name === "value" && siblings.has("onValueChange") && !optional && partsOf(propType).some((part) => isUndefined(part))) {
      this.#hit(prop, "nothing selected is `null`");
    }
    if (name !== "onChange" && name !== "onValueChange") return;
    for (const signature of this.checker.getNonNullableType(propType).getCallSignatures()) {
      const [first] = signature.getParameters();
      const argument = first && this.checker.getTypeOfSymbol(first);
      if (name === "onChange") {
        const isEvent = argument !== undefined && /Event\b/.test(this.checker.typeToString(argument));
        if (!isEvent) this.#hit(prop, "`onChange` passes a DOM event; for a value write `onValueChange`");
      } else {
        if (!siblings.has("value")) this.#hit(prop, "`onValueChange` belongs to a `value`");
        if (argument && partsOf(argument).some((part) => isUndefined(part))) this.#hit(prop, "nothing selected is `null`");
      }
    }
  }
}

/** Every broken naming rule in what the entry files export. */
export function findPropNameHits({
  program,
  entries,
  isOwn,
}: {
  program: ts.Program;
  entries: readonly string[];
  /** Whether a file belongs to the kit. */
  isOwn: (file: string) => boolean;
}): { hits: PropNameHit[]; checked: ReadonlySet<string> } {
  const checker = program.getTypeChecker();
  const walk = new PropWalk(checker, isOwn);
  for (const entry of entries) {
    const file = program.getSourceFile(entry);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) throw new Error(`${entry} exports nothing`);
    for (const exported of checker.getExportsOfModule(module)) {
      const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      if (!symbol.declarations?.some((declaration) => isOwn(declaration.getSourceFile().fileName))) continue;
      const { name } = exported;
      if (symbol.flags & ts.SymbolFlags.Value) {
        // A component or a hook: its one argument is the props. A plain function has no props.
        if (!/^(?:[A-Z]|use[A-Z])/.test(name)) continue;
        for (const signature of checker.getTypeOfSymbol(symbol).getCallSignatures()) {
          const [props] = signature.getParameters();
          if (props) walk.visitInput({ type: checker.getTypeOfSymbol(props), owner: name });
          if (!name.startsWith("use")) continue;
          // What a hook hands out is a result; only what its functions take is input.
          for (const result of partsOf(signature.getReturnType())) {
            for (const member of [result, ...result.getProperties().map((property) => checker.getTypeOfSymbol(property))]) {
              for (const call of member.getCallSignatures()) {
                for (const parameter of call.getParameters()) {
                  walk.visitInput({ type: checker.getTypeOfSymbol(parameter), owner: name });
                }
              }
            }
          }
        }
      } else if (/(?:Props|Options)$/.test(name)) {
        walk.visitInput({ type: checker.getDeclaredTypeOfSymbol(symbol), owner: name });
      }
    }
  }
  const unique = new Map(walk.hits.map((hit) => [`${hit.prop}: ${hit.problem}`, hit]));
  return { hits: [...unique.values()], checked: walk.checked };
}

/** A `label` prop that nobody can see: everything it is used for is an accessible name. */
export function findInvisibleLabels({ source, file }: { source: string; file: string }): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits: string[] = [];
  const usesIn = (body: ts.Node, binding: ts.Node): ts.Identifier[] => {
    const found: ts.Identifier[] = [];
    const visit = (node: ts.Node): void => {
      const isName =
        (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) ||
        (ts.isJsxAttribute(node.parent) && node.parent.name === node) ||
        (ts.isPropertyAssignment(node.parent) && node.parent.name === node);
      if (ts.isIdentifier(node) && node.text === "label" && node !== binding && !isName) found.push(node);
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(body, visit);
    return found;
  };
  const isAccessibleName = (use: ts.Node): boolean => {
    for (let at: ts.Node | undefined = use.parent; at; at = at.parent) {
      if (ts.isJsxAttribute(at)) return /^aria-?label$/i.test(at.name.getText(tree));
      if (ts.isJsxElement(at) || ts.isStatement(at)) return false;
    }
    return false;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isBindingElement(node) && ts.isIdentifier(node.name) && node.name.text === "label" && !node.propertyName) {
      const parameter = node.parent.parent;
      const fn = parameter.parent;
      if (ts.isParameter(parameter) && ts.isFunctionLike(fn) && "body" in fn && fn.body) {
        const uses = usesIn(fn.body, node.name);
        if (uses.length > 0 && uses.every((use) => isAccessibleName(use))) {
          hits.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}

/** The `aria-*` attributes each exported component takes, by component name. */
export function acceptedAriaAttributes({
  program,
  entries,
}: {
  program: ts.Program;
  entries: readonly string[];
}): ReadonlyMap<string, ReadonlySet<string>> {
  const checker = program.getTypeChecker();
  const accepted = new Map<string, Set<string>>();
  for (const entry of entries) {
    const file = program.getSourceFile(entry);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) throw new Error(`${entry} exports nothing`);
    for (const exported of checker.getExportsOfModule(module)) {
      const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      if (!/^[A-Z]/.test(exported.name) || !(symbol.flags & ts.SymbolFlags.Value)) continue;
      for (const signature of checker.getTypeOfSymbol(symbol).getCallSignatures()) {
        const [props] = signature.getParameters();
        const names = accepted.get(exported.name) ?? new Set<string>();
        accepted.set(exported.name, names);
        for (const part of props ? partsOf(checker.getTypeOfSymbol(props)) : []) {
          for (const property of checker.getPropertiesOfType(part)) {
            if (property.name.startsWith("aria-")) names.add(property.name);
          }
        }
      }
    }
  }
  return accepted;
}

/**
 * An `aria-*` attribute on a kit component that does not take it. TypeScript
 * accepts every attribute with a hyphen, so the name would be lost in silence.
 */
export function findIgnoredAriaAttributes({
  source,
  file,
  accepted,
}: {
  source: string;
  file: string;
  accepted: ReadonlyMap<string, ReadonlySet<string>>;
}): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const kitNames = new Map<string, string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    if (!from.startsWith("@checkstack/ui") && !(file.startsWith("core/ui/") && from.startsWith("."))) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) kitNames.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const takes = accepted.get(kitNames.get(node.tagName.getText(tree)) ?? "");
      for (const attribute of takes ? node.attributes.properties : []) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const name = attribute.name.getText(tree);
        if (!name.startsWith("aria-") || takes?.has(name)) continue;
        const line = tree.getLineAndCharacterOfPosition(attribute.getStart(tree)).line + 1;
        hits.push(`${file}:${line} <${node.tagName.getText(tree)} ${name}>`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}

/** Published paths that name a source file: moving the file would break a plugin. */
export function sourcePaths({ exports }: { exports: Readonly<Record<string, unknown>> }): string[] {
  return Object.keys(exports).filter((subpath) => /^\.\/src\//.test(subpath));
}

/** A program over the given entry files with the settings of the kit. */
export function createKitProgram({ root }: { root: string }): { program: ts.Program; entries: string[] } {
  const kit = path.join(root, "core/ui");
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(kit, "tsconfig.json"),
    { noEmit: true, composite: false, incremental: false },
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    } },
  );
  if (!config) throw new Error("core/ui/tsconfig.json is missing");
  const entries = [path.join(kit, "src/index.ts"), path.join(kit, "src/components/CodeEditor/index.ts")];
  return { program: ts.createProgram(entries, config.options), entries };
}
