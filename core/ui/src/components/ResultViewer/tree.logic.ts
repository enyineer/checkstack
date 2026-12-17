/**
 * The value tree behind the viewer's ARIA tree. The tree is never fully
 * materialized: `flattenVisible` walks the parsed value and only descends into
 * expanded nodes, so cost is proportional to what is on screen. Every row
 * carries its TRUE `level`, `setSize` and `posInSet` so a virtualized window
 * still announces correct positions to screen readers.
 */
import { childJsonPath, extractErrorMessage } from "@checkstack/common";
import { sniffBodyFormat, type BodyFormat } from "./format.logic";
import { getXmlCodec } from "./xml-codec";

export type TreeValueType =
  | "object"
  | "array"
  | "string"
  | "number"
  | "boolean"
  | "null";

export interface TreeRow {
  /** Readable JSONPath of the node (`$`, `$.items[0].status`). */
  path: string;
  /** Key under its parent (array index or property name); undefined for the root. */
  key?: string | number;
  value: unknown;
  type: TreeValueType;
  /** 1-based depth (root = 1). */
  level: number;
  setSize: number;
  posInSet: number;
  /** Child count for containers. */
  childCount: number;
  expandable: boolean;
  expanded: boolean;
  parentPath?: string;
}

export const ROOT_PATH = "$";

export function treeTypeOf(value: unknown): TreeValueType {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "object": {
      return "object";
    }
    case "string": {
      return "string";
    }
    case "number":
    case "bigint": {
      return "number";
    }
    case "boolean": {
      return "boolean";
    }
    default: {
      return "string";
    }
  }
}

function entriesOf(value: unknown): Array<[string | number, unknown]> {
  if (Array.isArray(value)) return value.map((item, index) => [index, item]);
  if (value !== null && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>);
  }
  return [];
}

export function isContainer(value: unknown): boolean {
  return value !== null && typeof value === "object";
}

/**
 * Flatten the visible rows. `expanded` holds the paths of open containers.
 */
export function flattenVisible({
  value,
  expanded,
  rootPath = ROOT_PATH,
  showRoot = false,
}: {
  value: unknown;
  expanded: ReadonlySet<string>;
  rootPath?: string;
  /** Render the root as its own row (otherwise its children are level 1). */
  showRoot?: boolean;
}): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = ({
    node,
    path,
    key,
    level,
    setSize,
    posInSet,
    parentPath,
  }: {
    node: unknown;
    path: string;
    key?: string | number;
    level: number;
    setSize: number;
    posInSet: number;
    parentPath?: string;
  }) => {
    const children = isContainer(node) ? entriesOf(node) : [];
    const expandable = isContainer(node) && children.length > 0;
    const open = expandable && expanded.has(path);
    rows.push({
      path,
      ...(key === undefined ? {} : { key }),
      value: node,
      type: treeTypeOf(node),
      level,
      setSize,
      posInSet,
      childCount: children.length,
      expandable,
      expanded: open,
      ...(parentPath === undefined ? {} : { parentPath }),
    });
    if (open) visitChildren({ node, path, level: level + 1, children });
  };
  const visitChildren = ({
    path,
    level,
    children,
  }: {
    node: unknown;
    path: string;
    level: number;
    children: Array<[string | number, unknown]>;
  }) => {
    for (const [index, [childKey, child]] of children.entries()) {
      visit({
        node: child,
        path: childJsonPath({ parent: path, key: childKey }),
        key: childKey,
        level,
        setSize: children.length,
        posInSet: index + 1,
        parentPath: path,
      });
    }
  };
  if (showRoot || !isContainer(value)) {
    visit({ node: value, path: rootPath, level: 1, setSize: 1, posInSet: 1 });
  } else {
    visitChildren({ node: value, path: rootPath, level: 1, children: entriesOf(value) });
  }
  return rows;
}

/** Count nodes, stopping early once `cap` is exceeded. */
export function countNodes({ value, cap }: { value: unknown; cap: number }): number {
  let count = 0;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const node = stack.pop();
    count += 1;
    if (count > cap) return count;
    if (isContainer(node)) {
      for (const [, child] of entriesOf(node)) stack.push(child);
    }
  }
  return count;
}

/** Paths of every container up to `depth` levels below the root. */
export function defaultExpanded({
  value,
  depth = 2,
  rootPath = ROOT_PATH,
  maxPaths = 500,
}: {
  value: unknown;
  depth?: number;
  rootPath?: string;
  maxPaths?: number;
}): Set<string> {
  const out = new Set<string>([rootPath]);
  const walk = (node: unknown, path: string, level: number) => {
    if (level >= depth || out.size >= maxPaths) return;
    for (const [key, child] of entriesOf(node)) {
      if (!isContainer(child)) continue;
      const childPath = childJsonPath({ parent: path, key });
      out.add(childPath);
      walk(child, childPath, level + 1);
    }
  };
  walk(value, rootPath, 1);
  return out;
}

/** Every container path (for "expand all"), capped. */
export function allContainerPaths({
  value,
  rootPath = ROOT_PATH,
  cap = 20_000,
}: {
  value: unknown;
  rootPath?: string;
  cap?: number;
}): Set<string> {
  const out = new Set<string>();
  const stack: Array<{ node: unknown; path: string }> = [{ node: value, path: rootPath }];
  while (stack.length > 0 && out.size < cap) {
    const { node, path } = stack.pop()!;
    if (!isContainer(node)) continue;
    out.add(path);
    for (const [key, child] of entriesOf(node)) {
      if (isContainer(child)) stack.push({ node: child, path: childJsonPath({ parent: path, key }) });
    }
  }
  return out;
}

/**
 * Ancestor container paths of a JSONPath (`$.a.b[2].c` -> `$`, `$.a`,
 * `$.a.b`, `$.a.b[2]`), so a highlighted value can be revealed in place.
 */
export function ancestorPaths(path: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < path.length; i++) {
    const ch = path[i]!;
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[") {
      if (depth === 0 && i > 0) out.push(path.slice(0, i));
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
    } else if (ch === "." && depth === 0 && i > 0) {
      out.push(path.slice(0, i));
    }
  }
  return out;
}

export type ParsedBody =
  | { format: "json"; value: unknown; nodeCount: number }
  | { format: "xml"; value: unknown; nodeCount: number }
  | { format: "text"; error?: string };

/** Tree view limits: above these the viewer defaults to Raw. */
export const TREE_MAX_BYTES = 1024 * 1024;
export const TREE_MAX_NODES = 20_000;
/** Above this size, parsing runs in a Web Worker. */
export const WORKER_THRESHOLD_BYTES = 200 * 1024;

/**
 * Whether `parseBody` would parse this body as XML but the (lazily loaded, see
 * xml-codec.ts) parser is not ready yet. Callers that need the real result
 * `await loadXmlCodec()` first.
 */
export function needsXmlCodec({
  text,
  contentType,
  format: forced,
}: {
  text: string;
  contentType?: string;
  format?: BodyFormat;
}): boolean {
  return (
    (forced ?? sniffBodyFormat({ contentType, text })) === "xml" &&
    getXmlCodec() === undefined
  );
}

/** Parse a body into a tree value (JSON or XML) or report it as text. */
export function parseBody({
  text,
  contentType,
  format: forced,
}: {
  text: string;
  contentType?: string;
  format?: BodyFormat;
}): ParsedBody {
  const format = forced ?? sniffBodyFormat({ contentType, text });
  if (format === "json") {
    try {
      const value: unknown = JSON.parse(text);
      return { format: "json", value, nodeCount: countNodes({ value, cap: TREE_MAX_NODES }) };
    } catch (error) {
      return {
        format: "text",
        error: `Not valid JSON: ${extractErrorMessage(error)}`,
      };
    }
  }
  if (format === "xml") {
    const xml = getXmlCodec();
    // Parser not loaded yet: show the body as text rather than guess.
    if (!xml) return { format: "text" };
    try {
      const value: unknown = xml.parser.parse(text, true);
      return { format: "xml", value, nodeCount: countNodes({ value, cap: TREE_MAX_NODES }) };
    } catch (error) {
      return {
        format: "text",
        error: `Not valid XML: ${extractErrorMessage(error)}`,
      };
    }
  }
  return { format: "text" };
}

/** Whether a body should open in Raw rather than as a tree. */
export function prefersRaw({
  byteLength,
  nodeCount,
}: {
  byteLength: number;
  nodeCount?: number;
}): boolean {
  return byteLength > TREE_MAX_BYTES || (nodeCount ?? 0) > TREE_MAX_NODES;
}

/** Pretty-printed text of a parsed value (JSON). */
export function prettyText(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}
