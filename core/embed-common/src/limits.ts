/**
 * Hard bounds of the embed widget contracts.
 *
 * A widget layout and its resolved DTO cross a HOST boundary (they are served
 * as JSON to a non-Checkstack frontend such as Backstage) and are rendered
 * there. A malicious or accidentally huge layout must therefore be bounded
 * before it leaves Checkstack: every string, array and nesting depth has a
 * ceiling, checked by the schema and by {@link measureWidgetLayout}.
 */

/** The version of the widget layout vocabulary this package defines. */
export const WIDGET_LAYOUT_VERSION = 1;

/** Size ceilings for the widget DTO envelope and the data it carries. */
export const WIDGET_DATA_LIMITS = {
  /** A widget id (`<pluginId>.<localId>`), also the declaration id ceiling. */
  maxIdLength: 128,
  /** A single-line text field (a label, a badge, a value). */
  maxTextLength: 2000,
  /** A markdown block (sanitised before it reaches the host). */
  maxMarkdownLength: 8000,
  /** Any URL served to the host. */
  maxUrlLength: 2048,
  /** A short label or title. */
  maxLabelLength: 200,
  /** Any array in a layout or a DTO. */
  maxArrayItems: 100,
  /** A data binding path into the widget's own data source. */
  maxPathLength: 256,
} as const;

/** Structural ceilings of a widget layout tree. */
export const WIDGET_LAYOUT_LIMITS = {
  /** Maximum nesting depth of layout nodes. */
  maxDepth: 8,
  /** Maximum total number of nodes in one layout. */
  maxNodes: 250,
  /** Maximum direct children of one container node. */
  maxChildren: 50,
  /** Maximum columns of a `columns` or `grid` node. */
  maxColumns: 12,
} as const;

/** One layout node, in the loose shape {@link measureWidgetLayout} walks. */
export interface MeasurableLayoutNode {
  readonly type?: string;
  /** Direct children (containers), when present. */
  readonly children?: unknown;
  /** Columns (the `columns` primitive), when present; a number on `grid`. */
  readonly columns?: unknown;
}

/** The measured size of a layout tree. */
export interface WidgetLayoutSize {
  /** Total number of nodes, including the root. */
  nodes: number;
  /** Deepest nesting level, where the root is depth 1. */
  depth: number;
}

/**
 * Count the nodes and the depth of a layout tree. Pure and defensive: it never
 * trusts the input shape, so it is safe to call on unvalidated host input. Used
 * by the layout schema's `superRefine` and directly by callers that need the
 * size of an already-parsed layout.
 */
export function measureWidgetLayout({
  node,
}: {
  node: MeasurableLayoutNode;
}): WidgetLayoutSize {
  let nodes = 0;
  let maxDepth = 0;
  const asNode = (value: unknown): MeasurableLayoutNode | undefined =>
    typeof value === "object" && value !== null
      ? (value as MeasurableLayoutNode)
      : undefined;
  const asNodes = (value: unknown): MeasurableLayoutNode[] =>
    Array.isArray(value)
      ? value
          .map((child) => asNode(child))
          .filter((child): child is MeasurableLayoutNode => child !== undefined)
      : [];
  const visit = (current: MeasurableLayoutNode, depth: number): void => {
    nodes += 1;
    if (depth > maxDepth) maxDepth = depth;
    const children: MeasurableLayoutNode[] = [
      ...asNodes(current.children),
      ...asNodes(current.columns).flatMap((column) => asNodes(column.children)),
    ];
    for (const child of children) visit(child, depth + 1);
  };
  visit(node, 1);
  return { nodes, depth: maxDepth };
}
