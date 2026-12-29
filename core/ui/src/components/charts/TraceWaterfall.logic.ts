import { assignSeriesStyles, type SeriesStyle } from "./chart-palette";
import { formatDuration } from "@checkstack/common";
/**
 * Pure geometry/tree helpers for the {@link TraceWaterfall} component.
 *
 * Framework-free and side-effect-free so they can be unit-tested in isolation
 * (see `TraceWaterfall.logic.test.ts`). The component owns all DOM/SVG concerns;
 * everything about building the span tree, flattening the visible rows and
 * placing bars on the shared time axis lives here.
 */

/** Span status as served by the trace store (mirrors OTel status codes). */
export type WaterfallSpanStatus = "unset" | "ok" | "error";

/**
 * One span as consumed by the waterfall. Deliberately decoupled from
 * `@checkstack/tracestream-common`'s `TraceSpan` so the UI package carries no
 * domain dependency: callers map their spans onto this shape. `startTs` accepts
 * a `Date` or a millisecond epoch number.
 */
export interface WaterfallSpan {
  spanId: string;
  parentSpanId?: string | null;
  name: string;
  serviceName?: string | null;
  kind: string;
  startTs: Date | number;
  durationMs: number;
  statusCode: WaterfallSpanStatus;
}

/** A span placed in the tree with its depth and shared-axis geometry. */
export interface TraceTreeNode {
  span: WaterfallSpan;
  spanId: string;
  /** 0 for roots (true roots AND promoted orphans). */
  depth: number;
  /** Absolute start on the trace axis, ms epoch. */
  startMs: number;
  /** Absolute end (`startMs + max(0, durationMs)`), ms epoch. */
  endMs: number;
  /** Left offset as a fraction [0,1] of the trace's total span. */
  leftFraction: number;
  /** Width as a fraction [0,1] of the trace's total span. */
  widthFraction: number;
  /** This span's own status is `error`. */
  isError: boolean;
  children: TraceTreeNode[];
}

/** Result of building a trace tree from a flat span set. */
export interface TraceTree {
  roots: TraceTreeNode[];
  /** Earliest span start across the trace, ms epoch. */
  startMs: number;
  /** Latest span end across the trace, ms epoch. */
  endMs: number;
  /** `endMs - startMs`, ms (>= 0). */
  totalMs: number;
  /** Number of spans placed in the tree (deduped by spanId). */
  spanCount: number;
}

/** Coerce a `Date | number` start into a millisecond epoch. */
export function toMs(ts: Date | number): number {
  return typeof ts === "number" ? ts : ts.getTime();
}

/**
 * Build the hierarchical trace tree from a flat span set.
 *
 * Roots are spans with no parent OR whose `parentSpanId` is not present in the
 * set: such ORPHANS are promoted to the root level (documented behavior - there
 * is no visible synthetic node, they simply render at depth 0). Children are
 * ordered by start time (ties broken by spanId for stability). A `visited` guard
 * makes the walk safe against duplicate spanIds and parent/child cycles; any
 * span trapped in a cycle with no path from a root is appended as a root so it
 * is never silently dropped. The walks use a list instead of recursion: a chain
 * of 10,000 steps is deeper than the call stack.
 *
 * All spans share ONE time axis: `leftFraction`/`widthFraction` are computed
 * against the trace's `[startMs, endMs]` extent, so a bar's horizontal position
 * and length are literally when it ran and how long it took.
 */
export function buildTraceTree({
  spans,
}: {
  spans: ReadonlyArray<WaterfallSpan>;
}): TraceTree {
  if (spans.length === 0) {
    return { roots: [], startMs: 0, endMs: 0, totalMs: 0, spanCount: 0 };
  }

  const byId = new Map<string, WaterfallSpan>();
  for (const s of spans) byId.set(s.spanId, s);

  // Trace extent across every span (use the deduped set so a duplicated spanId
  // does not distort the axis).
  let startMs = Number.POSITIVE_INFINITY;
  let endMs = Number.NEGATIVE_INFINITY;
  for (const s of byId.values()) {
    const start = toMs(s.startTs);
    const end = start + Math.max(0, s.durationMs);
    if (start < startMs) startMs = start;
    if (end > endMs) endMs = end;
  }
  const totalMs = Math.max(0, endMs - startMs);
  const denom = totalMs <= 0 ? 1 : totalMs;

  const childrenOf = new Map<string, WaterfallSpan[]>();
  const rootSpans: WaterfallSpan[] = [];
  for (const s of byId.values()) {
    const pid = s.parentSpanId ?? null;
    if (pid !== null && pid !== s.spanId && byId.has(pid)) {
      const bucket = childrenOf.get(pid);
      if (bucket) bucket.push(s);
      else childrenOf.set(pid, [s]);
    } else {
      rootSpans.push(s);
    }
  }

  const byStart = (a: WaterfallSpan, b: WaterfallSpan): number => {
    const d = toMs(a.startTs) - toMs(b.startTs);
    if (d !== 0) return d;
    return a.spanId < b.spanId ? -1 : a.spanId > b.spanId ? 1 : 0;
  };

  const visited = new Set<string>();
  let placed = 0;

  const placeNode = (span: WaterfallSpan, depth: number): TraceTreeNode => {
    visited.add(span.spanId);
    placed += 1;
    const spanStart = toMs(span.startTs);
    const duration = Math.max(0, span.durationMs);
    const spanEnd = spanStart + duration;
    const rawLeft = (spanStart - startMs) / denom;
    const leftFraction = Math.min(1, Math.max(0, rawLeft));
    const rawWidth = duration / denom;
    const maxWidth = 1 - leftFraction;
    const widthFraction = Math.min(maxWidth, Math.max(0, rawWidth));
    return {
      span,
      spanId: span.spanId,
      depth,
      startMs: spanStart,
      endMs: spanEnd,
      leftFraction,
      widthFraction,
      isError: span.statusCode === "error",
      children: [],
    };
  };

  const buildSubtree = (span: WaterfallSpan): TraceTreeNode => {
    const root = placeNode(span, 0);
    const open = [root];
    for (let node = open.pop(); node; node = open.pop()) {
      const { depth } = node;
      node.children = (childrenOf.get(node.spanId) ?? [])
        .filter((child) => !visited.has(child.spanId))
        .toSorted(byStart)
        .map((child) => placeNode(child, depth + 1));
      for (const child of node.children) open.push(child);
    }
    return root;
  };

  const roots = rootSpans.toSorted(byStart).map((s) => buildSubtree(s));

  // Any span caught in a parent/child cycle (never reached from a root) is
  // surfaced as a root rather than dropped.
  for (const s of byId.values()) {
    if (!visited.has(s.spanId)) roots.push(buildSubtree(s));
  }
  roots.sort((a, b) => byStart(a.span, b.span));

  return { roots, startMs, endMs, totalMs, spanCount: placed };
}

/** One flattened, currently-visible waterfall row (feeds the virtual list). */
export interface WaterfallRow {
  spanId: string;
  span: WaterfallSpan;
  depth: number;
  hasChildren: boolean;
  /** True when this node is collapsed (its subtree is hidden). */
  collapsed: boolean;
  startMs: number;
  endMs: number;
  leftFraction: number;
  widthFraction: number;
  isError: boolean;
}

/** Every node of the trees in display order; `skipChildren` leaves a subtree out. */
function* walkTree({
  roots,
  skipChildren = () => false,
}: {
  roots: ReadonlyArray<TraceTreeNode>;
  skipChildren?: (node: TraceTreeNode) => boolean;
}): Generator<TraceTreeNode> {
  const open = roots.toReversed();
  for (let node = open.pop(); node; node = open.pop()) {
    yield node;
    if (skipChildren(node)) continue;
    for (const child of node.children.toReversed()) open.push(child);
  }
}

/**
 * Depth-first pre-order flatten of the tree into the rows currently visible,
 * skipping the subtrees of collapsed nodes. Producing a flat array is what lets
 * the component virtualize: collapsing a node simply shortens the array the
 * virtualizer windows over.
 */
export function flattenVisibleRows({
  roots,
  collapsed,
}: {
  roots: ReadonlyArray<TraceTreeNode>;
  collapsed: ReadonlySet<string>;
}): WaterfallRow[] {
  const rows: WaterfallRow[] = [];
  const isHidden = (node: TraceTreeNode) => collapsed.has(node.spanId);
  for (const node of walkTree({ roots, skipChildren: isHidden })) {
    const hasChildren = node.children.length > 0;
    rows.push({
      spanId: node.spanId,
      span: node.span,
      depth: node.depth,
      hasChildren,
      collapsed: hasChildren && isHidden(node),
      startMs: node.startMs,
      endMs: node.endMs,
      leftFraction: node.leftFraction,
      widthFraction: node.widthFraction,
      isError: node.isError,
    });
  }
  return rows;
}

/**
 * Format a span duration for the waterfall's duration column and axis: the
 * shared `formatDuration` with sub-second precision (spans are often
 * microseconds-to-milliseconds): a real sub-millisecond span reads as "<1ms"
 * rather than a bare "0", millisecond spans keep whole ms, and sub-minute
 * spans get one decimal so "1.4s" stays honest.
 */
export function formatSpanDuration(ms: number): string {
  const length = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  return formatDuration({ ms: length, style: "compact", fractional: true });
}

/** Below this width (px) the waterfall uses its phone columns. */
const NARROW_PX = 560;
/** Room one time label needs on the axis, px. */
const AXIS_LABEL_PX = 66;

/** How the waterfall splits its width, in px of the whole component. */
export interface WaterfallColumns {
  /** CSS grid columns, shared by the axis header and every row. */
  template: string;
  /** Width left for the bars. */
  lanePx: number;
}

/**
 * The columns at a given width. On a phone the step names get the most room: a
 * name cut to "POST /api/v..." says less than a shorter bar does.
 */
export function waterfallColumns({ width }: { width: number }): WaterfallColumns {
  const padding = 16;
  if (width < NARROW_PX) {
    const duration = 58;
    const lane = Math.max(64, Math.round((width - padding - duration) * 0.3));
    return { template: `minmax(0, 1fr) ${lane}px ${duration}px`, lanePx: lane - 16 };
  }
  const name = Math.max(180, width * 0.36);
  return {
    template: "minmax(180px, 36%) 1fr 76px",
    lanePx: Math.max(1, width - padding - name - 76 - 16),
  };
}

/** One label on the time axis of a trace. */
export interface WaterfallTick {
  fraction: number;
  label: string;
}

/**
 * Time labels for the axis: as many as the lane has room for (5, 3 or 2), and
 * never the same text twice. A trace of no length has one moment, so one label.
 */
export function waterfallTicks({
  totalMs,
  lanePx,
  formatMs,
}: {
  totalMs: number;
  lanePx: number;
  formatMs: (ms: number) => string;
}): WaterfallTick[] {
  if (!(totalMs > 0)) return [{ fraction: 0, label: formatMs(0) }];
  const steps = lanePx >= AXIS_LABEL_PX * 5 ? 4 : lanePx >= AXIS_LABEL_PX * 3 ? 2 : 1;
  const end = formatMs(totalMs);
  const seen = new Set<string>([end]);
  const ticks: WaterfallTick[] = [];
  for (let i = 0; i < steps; i += 1) {
    const label = formatMs((totalMs * i) / steps);
    if (seen.has(label)) continue;
    seen.add(label);
    ticks.push({ fraction: i / steps, label });
  }
  return [...ticks, { fraction: 1, label: end }];
}

/**
 * The style of every service in a trace. Names are taken in sorted order, so no
 * two services of a trace share a style and traces with the same services look
 * the same. (A hash of the name gave three of five services one color.)
 */
export function serviceStyles({
  spans,
}: {
  spans: ReadonlyArray<Pick<WaterfallSpan, "serviceName">>;
}): Map<string, SeriesStyle> {
  const names = new Set(spans.flatMap((s) => (s.serviceName ? [s.serviceName] : [])));
  return assignSeriesStyles({ ids: [...names].toSorted() });
}

/**
 * Collect every spanId in the tree that has children (the collapsible nodes).
 * Used to implement "collapse all" / "expand all" without re-walking in the
 * component.
 */
export function collectParentSpanIds({
  roots,
}: {
  roots: ReadonlyArray<TraceTreeNode>;
}): string[] {
  const ids: string[] = [];
  for (const node of walkTree({ roots })) {
    if (node.children.length > 0) ids.push(node.spanId);
  }
  return ids;
}
