/**
 * Form-layout audit of frontend source: fields only line up when they share
 * one control height and one row grid, so the pieces that break alignment are
 * banned and the shared kit (`Label`, `FormRow`, `FormGrid`, the shared
 * pickers) is the only way in.
 *
 * - `raw-label`: a raw `<label>` element. Use `Label` or `FormRow`.
 * - `native-datalist`: a `<datalist>` or a `list=` prop on an input. The
 *   browser draws its own dropdown arrow and height. Use `Select` or
 *   `ResourcePicker`.
 * - `control-height-override`: an `h-*` class on `Input` / `SelectTrigger` /
 *   `Textarea`-like controls. Every control shares one height; pass
 *   `controlSize="sm"` for the dense variant.
 * - `hand-rolled-form-row`: a grid / flex container whose direct children
 *   hold two or more labeled controls, also through a component of the same
 *   file that is only such a container around its `children`. Use `FormGrid`
 *   with `FormRow` children so labels, controls and help share row tracks
 *   (subgrid).
 */

export type FormLayoutRule =
  | "raw-label"
  | "native-datalist"
  | "control-height-override"
  | "hand-rolled-form-row";

export interface FormLayoutFinding {
  rule: FormLayoutRule;
  line: number;
}

/** Components that frame a single-line control and so own their height. */
const HEIGHT_OWNING_TAGS = new Set([
  "Input",
  "SelectTrigger",
  "NumberInput",
  "DurationInput",
  "TemplateValueInput",
  "ColorPicker",
  "TimeOfDayInput",
  "DateTimePicker",
  "ResourcePicker",
]);

/** Tags that label a control. */
const LABEL_TAGS = new Set(["Label", "label", "FormRow"]);

/** Tags that are (or wrap) a single-line form control. */
const CONTROL_TAGS = new Set([
  ...HEIGHT_OWNING_TAGS,
  "input",
  "select",
  "textarea",
  "Select",
  "Textarea",
  "SegmentedControl",
  "Toggle",
  "Checkbox",
  "FormRow",
]);

/** Replace comments with spaces (keeps offsets and line numbers). */
function stripComments({ source }: { source: string }): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:])\/\/[^\n]*/g, (_match, prefix: string) => prefix + " ".repeat(_match.length - prefix.length));
}

interface JsxTag {
  name: string;
  /** Raw text of the opening tag. */
  text: string;
  start: number;
  end: number;
  selfClosing: boolean;
  closing: boolean;
}

function readTagEnd({ source, from }: { source: string; from: number }): number {
  let depth = 0;
  let quote: string | undefined;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === quote && source[index - 1] !== "\\") quote = undefined;
    } else if (depth === 0 && (char === '"' || char === "'")) {
      quote = char;
    } else if (char === "{") {
      depth++;
    } else if (char === "}") {
      depth--;
    } else if (depth > 0 && (char === '"' || char === "'" || char === "`")) {
      let cursor = index + 1;
      while (cursor < source.length && source[cursor] !== char) {
        if (source[cursor] === "\\") cursor++;
        cursor++;
      }
      index = cursor;
    } else if (char === ">" && depth === 0) {
      return index;
    }
  }
  return -1;
}

function isJsxStart({ source, index }: { source: string; index: number }): boolean {
  const next = source[index + 1] ?? "";
  if (!/[A-Za-z/>]/.test(next)) return false;
  // `</x` is always a closing tag, even straight after JSX text.
  if (next === "/") return true;
  const before = source[index - 1] ?? "";
  if (/[\w$)\]]/.test(before)) return false;
  if (before === " " || before === "\t") {
    let cursor = index - 1;
    while (cursor >= 0 && (source[cursor] === " " || source[cursor] === "\t")) cursor--;
    // A tag at the start of a line is JSX, never a comparison.
    if (cursor >= 0 && source[cursor] === "\n") return true;
    const head = source.slice(Math.max(0, index - 12), index).trimEnd();
    if (/[\w$)\]]$/.test(head) && !/\b(?:return|default|yield|else)$/.test(head)) return false;
  }
  return true;
}

export function parseJsxTags({ source }: { source: string }): JsxTag[] {
  const tags: JsxTag[] = [];
  for (let index = 0; index < source.length; index++) {
    if (source[index] !== "<" || !isJsxStart({ source, index })) continue;
    const end = readTagEnd({ source, from: index + 1 });
    if (end < 0) continue;
    const text = source.slice(index, end + 1);
    const closing = text.startsWith("</");
    const nameMatch = /^<\/?([A-Za-z][\w.]*)?/.exec(text);
    const name = nameMatch?.[1] ?? "";
    tags.push({
      name,
      text,
      start: index,
      end,
      selfClosing: text.endsWith("/>"),
      closing,
    });
    index = end;
  }
  return tags;
}

interface JsxNode {
  tag: JsxTag;
  children: JsxNode[];
}

function buildTree({ tags }: { tags: JsxTag[] }): JsxNode[] {
  const roots: JsxNode[] = [];
  const stack: JsxNode[] = [];
  for (const tag of tags) {
    if (tag.closing) {
      // Pop to the matching opener; tolerate stray closers.
      for (let index = stack.length - 1; index >= 0; index--) {
        if (stack[index]!.tag.name === tag.name) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    const node: JsxNode = { tag, children: [] };
    const parent = stack.at(-1);
    (parent ? parent.children : roots).push(node);
    if (!tag.selfClosing) stack.push(node);
  }
  return roots;
}

function* walk({ nodes }: { nodes: JsxNode[] }): Generator<JsxNode> {
  for (const node of nodes) {
    yield node;
    yield* walk({ nodes: node.children });
  }
}

function subtreeHas({ node, names }: { node: JsxNode; names: Set<string> }): boolean {
  if (names.has(node.tag.name)) return true;
  return node.children.some((child) => subtreeHas({ node: child, names }));
}

function classTokens({ tagText }: { tagText: string }): string[] {
  const tokens: string[] = [];
  for (const match of tagText.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)) {
    tokens.push(...(match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/));
  }
  return tokens;
}

function classAttribute({ tagText }: { tagText: string }): string[] {
  const index = tagText.search(/\bclassName=/);
  if (index < 0) return [];
  return classTokens({ tagText: tagText.slice(index) });
}

const GRID_COLUMNS = /^(?:[a-z0-9]+:)*grid-cols-(?:[2-9]|1[0-2]|\[)/;
const FLEX = /^(?:[a-z0-9]+:)*flex$/;
const FLEX_COLUMN = /^(?:[a-z0-9]+:)*flex-col$/;

function isRowContainer({ node }: { node: JsxNode }): boolean {
  const name = node.tag.name;
  if (name === "FormGrid" || name !== name.toLowerCase()) return false;
  const tokens = classAttribute({ tagText: node.tag.text });
  if (tokens.some((token) => GRID_COLUMNS.test(token))) return true;
  return tokens.some((token) => FLEX.test(token)) && !tokens.some((token) => FLEX_COLUMN.test(token));
}

/**
 * A child that lays its own label and control out on ONE line (`flex
 * items-center gap-2`: a checkbox or switch with its caption). It has no
 * label line above a control, so it cannot misalign with a neighbor's.
 */
function isInlinePair({ node }: { node: JsxNode }): boolean {
  const tokens = classAttribute({ tagText: node.tag.text });
  const isFlex = tokens.some((token) => /^(?:[a-z0-9]+:)*(?:inline-)?flex$/.test(token));
  return isFlex && !tokens.some((token) => FLEX_COLUMN.test(token));
}

/**
 * Components of this file that are nothing but a grid / flex row around their
 * `children`: what stands between their tags is laid out by that row.
 */
function rowWrappers({ source, tree }: { source: string; tree: JsxNode[] }): Set<string> {
  const names = new Set<string>();
  for (const node of walk({ nodes: tree })) {
    if (!isRowContainer({ node })) continue;
    if (!/^\s*\{\s*children\s*\}\s*<\//.test(source.slice(node.tag.end + 1))) continue;
    const declarations = [
      ...source.slice(0, node.tag.start).matchAll(/(?:const|function)\s+([A-Z]\w*)/g),
    ];
    const name = declarations.at(-1)?.[1];
    if (name) names.add(name);
  }
  return names;
}

function lineOf({ source, index }: { source: string; index: number }): number {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor++) if (source[cursor] === "\n") line++;
  return line;
}

export function auditFormLayout({ source }: { source: string }): FormLayoutFinding[] {
  const clean = stripComments({ source });
  const tags = parseJsxTags({ source: clean });
  const findings: FormLayoutFinding[] = [];
  const add = ({ rule, index }: { rule: FormLayoutRule; index: number }) =>
    findings.push({ rule, line: lineOf({ source: clean, index }) });

  for (const tag of tags) {
    if (tag.closing) continue;
    if (tag.name === "label") add({ rule: "raw-label", index: tag.start });
    if (tag.name === "datalist") add({ rule: "native-datalist", index: tag.start });
    if ((tag.name === "input" || tag.name === "Input") && /\slist=/.test(tag.text)) {
      add({ rule: "native-datalist", index: tag.start });
    }
    if (HEIGHT_OWNING_TAGS.has(tag.name)) {
      const hasHeight = classAttribute({ tagText: tag.text }).some((token) =>
        /^(?:[a-z0-9]+:)*h-(?:\d|\[)/.test(token),
      );
      if (hasHeight) add({ rule: "control-height-override", index: tag.start });
    }
  }

  const tree = buildTree({ tags });
  const wrappers = rowWrappers({ source: clean, tree });
  for (const node of walk({ nodes: tree })) {
    if (!isRowContainer({ node }) && !wrappers.has(node.tag.name)) continue;
    const labeled = node.children.filter(
      (child) =>
        !isInlinePair({ node: child }) &&
        subtreeHas({ node: child, names: LABEL_TAGS }) &&
        subtreeHas({ node: child, names: CONTROL_TAGS }),
    );
    if (labeled.length >= 2) add({ rule: "hand-rolled-form-row", index: node.tag.start });
  }
  return findings;
}
