/**
 * Pure orthogonal edge routing for node-and-port diagrams. No DOM, no React:
 * node rectangles and port positions go in, one polyline per edge comes out.
 *
 * Nothing here knows about call flows, so the module can move to a shared
 * package (the dependency map has the same through-card problem) unchanged.
 *
 * The router searches a grid whose lines are the node rectangles (grown by a
 * margin), the port rows and a regular lane spacing. Edges are routed one
 * after another with A*; a segment another edge already uses is off limits,
 * so edges never share a lane. A node's inflated rectangle is an obstacle, so
 * an edge never crosses a card: a back-edge or self-loop goes around the
 * outside. Crossing another edge is allowed but costs extra, and so does every
 * bend.
 */

export interface Point {
  x: number;
  y: number;
}

export interface RoutingRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutingEdge {
  id: string;
  /** Node the edge leaves (its rectangle is an obstacle like any other). */
  sourceId: string;
  /** Node the edge enters. */
  targetId: string;
  /** Where the edge leaves: a point on the right edge of the source node. */
  from: Point;
  /** Where the edge enters: a point on the left edge of the target node. */
  to: Point;
  /** Edges with the same key may merge on their way into the same port. Defaults to the target id. */
  portKey?: string;
}

export interface RoutingOptions {
  /** Clear space kept around every node (also the length of the port stubs). */
  margin?: number;
  /** Distance between two parallel lanes. */
  laneGap?: number;
  /** Extra cost of one bend, in pixels of detour. */
  bendCost?: number;
  /** Extra cost of crossing another edge, in pixels of detour. */
  crossCost?: number;
}

const DEFAULTS: Required<RoutingOptions> = {
  margin: 18,
  laneGap: 12,
  bendCost: 36,
  crossCost: 60,
};

/** Slightly greedy A*: far fewer grid points visited for a route a few pixels longer. */
const HEURISTIC_WEIGHT = 1.5;
/** Grid points one search may expand before it gives up (a congested diagram falls back to a shared lane, then a plain line). */
const EXPANSION_BUDGET = 60_000;

/** Cost of sharing a lane when no clean route exists at all (never preferred). */
const SHARE_COST = 400;

type Axis = 0 | 1 | 2; // 0 = none yet, 1 = horizontal, 2 = vertical

interface Grid {
  xs: number[];
  ys: number[];
  /** Inflated obstacle rectangles. */
  boxes: Array<{ id: string; x0: number; y0: number; x1: number; y1: number }>;
}

const nonEmpty = (values: number[]) => (values.length > 0 ? values : [0]);

const round = (value: number): number => Math.round(value * 2) / 2;

function sortedUnique({ values }: { values: number[] }): number[] {
  return [...new Set(values.map((value) => round(value)))].toSorted(
    (a, b) => a - b,
  );
}

/** Uniform lane lines over [from, to], dropping any that sit within `clear` of a special line. */
function laneLines({
  from,
  to,
  gap,
  special,
}: {
  from: number;
  to: number;
  gap: number;
  special: number[];
}): number[] {
  const lines: number[] = [];
  const clear = gap * 0.4;
  for (let value = Math.floor(from / gap) * gap; value <= to; value += gap) {
    if (special.every((line) => Math.abs(line - value) >= clear)) {
      lines.push(value);
    }
  }
  return lines;
}

function buildGrid({
  rects,
  edges,
  margin,
  laneGap,
}: {
  rects: readonly RoutingRect[];
  edges: readonly RoutingEdge[];
  margin: number;
  laneGap: number;
}): Grid {
  const boxes = rects.map((rect) => ({
    id: rect.id,
    x0: rect.x - margin,
    y0: rect.y - margin,
    x1: rect.x + rect.width + margin,
    y1: rect.y + rect.height + margin,
  }));
  const specialX = [
    ...boxes.flatMap((box) => [box.x0, box.x1]),
    ...edges.flatMap((edge) => [edge.from.x + margin, edge.to.x - margin]),
  ];
  const specialY = [
    ...boxes.flatMap((box) => [box.y0, box.y1]),
    ...edges.flatMap((edge) => [edge.from.y, edge.to.y]),
  ];
  const pad = margin * 3;
  const minX = Math.min(...nonEmpty(specialX)) - pad;
  const maxX = Math.max(...nonEmpty(specialX)) + pad;
  const minY = Math.min(...nonEmpty(specialY)) - pad;
  const maxY = Math.max(...nonEmpty(specialY)) + pad;
  return {
    boxes,
    xs: sortedUnique({
      values: [
        ...specialX,
        minX,
        maxX,
        ...laneLines({ from: minX, to: maxX, gap: laneGap, special: specialX }),
      ],
    }),
    ys: sortedUnique({
      values: [
        ...specialY,
        minY,
        maxY,
        ...laneLines({ from: minY, to: maxY, gap: laneGap, special: specialY }),
      ],
    }),
  };
}

/** A small binary min-heap keyed by number. */
class MinHeap {
  private readonly keys: number[] = [];
  private readonly values: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push({ key, value }: { key: number; value: number }): void {
    this.keys.push(key);
    this.values.push(value);
    let index = this.keys.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.keys[parent]! <= this.keys[index]!) break;
      this.swap({ a: parent, b: index });
      index = parent;
    }
  }

  pop(): number {
    const top = this.values[0]!;
    const lastKey = this.keys.pop()!;
    const lastValue = this.values.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.values[0] = lastValue;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.keys.length && this.keys[left]! < this.keys[smallest]!)
          smallest = left;
        if (
          right < this.keys.length &&
          this.keys[right]! < this.keys[smallest]!
        )
          smallest = right;
        if (smallest === index) break;
        this.swap({ a: smallest, b: index });
        index = smallest;
      }
    }
    return top;
  }

  private swap({ a, b }: { a: number; b: number }): void {
    [this.keys[a], this.keys[b]] = [this.keys[b]!, this.keys[a]!];
    [this.values[a], this.values[b]] = [this.values[b]!, this.values[a]!];
  }
}

/** Index of `value` in a sorted array (it is always present: lines are built from the ports). */
function indexOfLine({
  lines,
  value,
}: {
  lines: number[];
  value: number;
}): number {
  const target = round(value);
  let low = 0;
  let high = lines.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const line = lines[mid]!;
    if (line === target) return mid;
    if (line < target) low = mid + 1;
    else high = mid - 1;
  }
  return Math.max(0, Math.min(lines.length - 1, low));
}

interface SearchContext {
  grid: Grid;
  width: number;
  /** Lane usage of the routes already laid down. */
  usedH: Set<number>;
  usedV: Set<number>;
  /** Grid points an earlier route passes straight through (value: axis) or turns on (3). */
  pointUse: Map<number, number>;
  /** Points reserved for one port: only that port's edges may pass them. */
  reserved: Map<number, string>;
  blockedPoint: Map<number, boolean>;
  blockedStep: Map<number, boolean>;
  options: Required<RoutingOptions>;
}

const pointKey = ({
  ctx,
  i,
  j,
}: {
  ctx: SearchContext;
  i: number;
  j: number;
}) => j * ctx.width + i;

function pointBlocked({
  ctx,
  i,
  j,
}: {
  ctx: SearchContext;
  i: number;
  j: number;
}): boolean {
  const key = pointKey({ ctx, i, j });
  const cached = ctx.blockedPoint.get(key);
  if (cached !== undefined) return cached;
  const x = ctx.grid.xs[i]!;
  const y = ctx.grid.ys[j]!;
  const blocked = ctx.grid.boxes.some(
    (box) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1,
  );
  ctx.blockedPoint.set(key, blocked);
  return blocked;
}

/** A step to a neighbouring grid point is blocked when it ends inside, or runs through, a node. */
function stepBlocked({
  ctx,
  i,
  j,
  ni,
  nj,
}: {
  ctx: SearchContext;
  i: number;
  j: number;
  ni: number;
  nj: number;
}): boolean {
  if (pointBlocked({ ctx, i: ni, j: nj })) return true;
  const key =
    pointKey({ ctx, i: Math.min(i, ni), j: Math.min(j, nj) }) * 2 +
    (i === ni ? 1 : 0);
  const cached = ctx.blockedStep.get(key);
  if (cached !== undefined) return cached;
  const { xs, ys } = ctx.grid;
  const x0 = Math.min(xs[i]!, xs[ni]!);
  const x1 = Math.max(xs[i]!, xs[ni]!);
  const y0 = Math.min(ys[j]!, ys[nj]!);
  const y1 = Math.max(ys[j]!, ys[nj]!);
  const blocked = ctx.grid.boxes.some((box) =>
    i === ni
      ? xs[i]! > box.x0 && xs[i]! < box.x1 && y0 < box.y1 && y1 > box.y0
      : ys[j]! > box.y0 && ys[j]! < box.y1 && x0 < box.x1 && x1 > box.x0,
  );
  ctx.blockedStep.set(key, blocked);
  return blocked;
}

interface Search {
  start: { i: number; j: number };
  goal: { i: number; j: number };
  owner: string;
  portKey: string;
  /** Allow sharing a used lane at SHARE_COST (the last resort). */
  relaxed: boolean;
}

/** One A* run. Returns the grid points of the path, or undefined when no route exists. */
function searchPath({
  ctx,
  search,
}: {
  ctx: SearchContext;
  search: Search;
}): Array<{ i: number; j: number }> | undefined {
  const { xs, ys } = ctx.grid;
  const { start, goal, relaxed } = search;
  // Sparse: a directed search touches a sliver of the grid.
  const best = new Map<number, number>();
  const from = new Map<number, number>();
  const stateOf = ({ i, j, axis }: { i: number; j: number; axis: Axis }) =>
    (j * xs.length + i) * 3 + axis;
  const heuristic = ({ i, j }: { i: number; j: number }) =>
    Math.abs(xs[i]! - xs[goal.i]!) + Math.abs(ys[j]! - ys[goal.j]!);
  const heap = new MinHeap();
  // Leaving a port always heads east (the stub), so the start axis is horizontal.
  const first = stateOf({ ...start, axis: 1 });
  best.set(first, 0);
  heap.push({ key: heuristic(start) * HEURISTIC_WEIGHT, value: first });
  let expanded = 0;
  const moves: Array<{ di: number; dj: number; axis: Axis }> = [
    { di: 1, dj: 0, axis: 1 },
    { di: -1, dj: 0, axis: 1 },
    { di: 0, dj: 1, axis: 2 },
    { di: 0, dj: -1, axis: 2 },
  ];
  while (heap.size > 0) {
    if (expanded++ > EXPANSION_BUDGET) return undefined;
    const state = heap.pop();
    const axis = (state % 3) as Axis;
    const cell = (state - axis) / 3;
    const i = cell % xs.length;
    const j = (cell - i) / xs.length;
    const cost = best.get(state)!;
    if (i === goal.i && j === goal.j) {
      // The stub into the port heads east: arriving on a vertical lane means one more bend.
      const path: Array<{ i: number; j: number }> = [];
      let walk = state;
      while (walk !== -1) {
        const a = (walk % 3) as Axis;
        const c = (walk - a) / 3;
        const ci = c % xs.length;
        path.push({ i: ci, j: (c - ci) / xs.length });
        walk = from.get(walk) ?? -1;
      }
      return path.toReversed();
    }
    for (const move of moves) {
      const ni = i + move.di;
      const nj = j + move.dj;
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
      if (stepBlocked({ ctx, i, j, ni, nj })) continue;
      const nextKey = pointKey({ ctx, i: ni, j: nj });
      const owner = ctx.reserved.get(nextKey);
      if (
        owner !== undefined &&
        owner !== search.owner &&
        owner !== search.portKey
      )
        continue;
      let step = Math.abs(xs[ni]! - xs[i]!) + Math.abs(ys[nj]! - ys[j]!);
      const turning = axis !== move.axis;
      const isStart = i === start.i && j === start.j;
      // A bend on a point another route already uses would read as a junction.
      if (turning && !isStart && ctx.pointUse.has(pointKey({ ctx, i, j }))) {
        continue;
      }
      if (turning) step += ctx.options.bendCost;
      const isGoal = ni === goal.i && nj === goal.j;
      const laneKey =
        move.axis === 1
          ? pointKey({ ctx, i: Math.min(i, ni), j })
          : pointKey({ ctx, i, j: Math.min(j, nj) });
      if ((move.axis === 1 ? ctx.usedH : ctx.usedV).has(laneKey)) {
        if (!relaxed) continue;
        step += SHARE_COST;
      }
      // Arriving on a vertical lane needs one more bend into the east-heading stub.
      if (isGoal && move.axis === 2) step += ctx.options.bendCost;
      const use = ctx.pointUse.get(nextKey);
      if (use !== undefined && !isGoal) {
        if (use === 3 || use === move.axis) {
          if (!relaxed) continue;
          step += SHARE_COST;
        } else {
          // A right-angle crossing of a straight route: allowed, never free.
          step += ctx.options.crossCost;
        }
      }
      const nextState = stateOf({ i: ni, j: nj, axis: move.axis });
      const total = cost + step;
      if (total < (best.get(nextState) ?? Infinity)) {
        best.set(nextState, total);
        from.set(nextState, state);
        heap.push({
          key: total + heuristic({ i: ni, j: nj }) * HEURISTIC_WEIGHT,
          value: nextState,
        });
      }
    }
  }
  return undefined;
}

function recordPath({
  ctx,
  path,
}: {
  ctx: SearchContext;
  path: Array<{ i: number; j: number }>;
}): void {
  for (let index = 0; index < path.length; index += 1) {
    const point = path[index]!;
    const prev = path[index - 1];
    const next = path[index + 1];
    const key = pointKey({ ctx, i: point.i, j: point.j });
    if (prev) {
      if (prev.j === point.j)
        ctx.usedH.add(
          pointKey({ ctx, i: Math.min(prev.i, point.i), j: point.j }),
        );
      else
        ctx.usedV.add(
          pointKey({ ctx, i: point.i, j: Math.min(prev.j, point.j) }),
        );
    }
    if (!prev || !next) continue;
    const inAxis = prev.j === point.j ? 1 : 2;
    const outAxis = next.j === point.j ? 1 : 2;
    const existing = ctx.pointUse.get(key);
    ctx.pointUse.set(
      key,
      inAxis === outAxis && existing === undefined ? inAxis : 3,
    );
  }
}

/** Merge collinear runs and drop zero-length steps: the polyline keeps only its corners. */
export function simplifyPolyline({ points }: { points: Point[] }): Point[] {
  const deduped = points.filter(
    (point, index) =>
      index === 0 ||
      point.x !== points[index - 1]!.x ||
      point.y !== points[index - 1]!.y,
  );
  return deduped.filter((point, index) => {
    const before = deduped[index - 1];
    const after = deduped[index + 1];
    if (!before || !after) return true;
    const straightX = before.x === point.x && point.x === after.x;
    const straightY = before.y === point.y && point.y === after.y;
    return !(straightX || straightY);
  });
}

/**
 * Route every edge. Returns one polyline per edge id: from the source port,
 * out to a clear lane, around the nodes, into the target port.
 */
export function routeEdges({
  rects,
  edges,
  options,
}: {
  rects: readonly RoutingRect[];
  edges: readonly RoutingEdge[];
  options?: RoutingOptions;
}): Map<string, Point[]> {
  const resolved = { ...DEFAULTS, ...options };
  const grid = buildGrid({
    rects,
    edges,
    margin: resolved.margin,
    laneGap: resolved.laneGap,
  });
  const ctx: SearchContext = {
    grid,
    width: grid.xs.length,
    usedH: new Set(),
    usedV: new Set(),
    pointUse: new Map(),
    reserved: new Map(),
    blockedPoint: new Map(),
    blockedStep: new Map(),
    options: resolved,
  };
  const cellOf = ({ x, y }: Point) => ({
    i: indexOfLine({ lines: grid.xs, value: x }),
    j: indexOfLine({ lines: grid.ys, value: y }),
  });
  const prepared = edges.map((edge) => {
    const start = cellOf({ x: edge.from.x + resolved.margin, y: edge.from.y });
    const goal = cellOf({ x: edge.to.x - resolved.margin, y: edge.to.y });
    const portKey = edge.portKey ?? `in:${edge.targetId}:${edge.to.y}`;
    // Reserve the stub ends so only their own edges pass through them.
    ctx.reserved.set(pointKey({ ctx, ...start }), edge.id);
    ctx.reserved.set(pointKey({ ctx, ...goal }), portKey);
    return { edge, start, goal, portKey };
  });
  const span = (item: (typeof prepared)[number]) =>
    Math.abs(item.edge.to.x - item.edge.from.x) +
    Math.abs(item.edge.to.y - item.edge.from.y);
  // Short, direct edges first: they get the straight lanes, long detours work around them.
  const ordered = prepared.toSorted(
    (a, b) => span(a) - span(b) || a.edge.id.localeCompare(b.edge.id),
  );
  const routes = new Map<string, Point[]>();
  for (const item of ordered) {
    const { edge, start, goal, portKey } = item;
    let path = searchPath({
      ctx,
      search: { start, goal, owner: edge.id, portKey, relaxed: false },
    });
    path ??= searchPath({
      ctx,
      search: { start, goal, owner: edge.id, portKey, relaxed: true },
    });
    if (path) recordPath({ ctx, path });
    const corners = path
      ? path.map(({ i, j }) => ({ x: grid.xs[i]!, y: grid.ys[j]! }))
      : [
          { x: edge.from.x + resolved.margin, y: edge.from.y },
          { x: edge.to.x - resolved.margin, y: edge.to.y },
        ];
    routes.set(
      edge.id,
      simplifyPolyline({ points: [edge.from, ...corners, edge.to] }),
    );
  }
  return routes;
}

/** True when the edge doubles back: its target lies at or left of where it leaves. */
export function isBackEdge({ from, to }: { from: Point; to: Point }): boolean {
  return to.x <= from.x;
}

/**
 * An SVG path through the corners with rounded bends. The radius shrinks to
 * fit short segments, so two close bends never overlap.
 */
export function roundedPath({
  points,
  radius,
}: {
  points: readonly Point[];
  radius: number;
}): string {
  if (points.length === 0) return "";
  const first = points[0]!;
  let path = `M ${first.x} ${first.y}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1]!;
    const corner = points[index]!;
    const after = points[index + 1]!;
    const inLength = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    const enter = {
      x: corner.x - ((corner.x - before.x) / inLength) * r,
      y: corner.y - ((corner.y - before.y) / inLength) * r,
    };
    const leave = {
      x: corner.x + ((after.x - corner.x) / outLength) * r,
      y: corner.y + ((after.y - corner.y) / outLength) * r,
    };
    path += ` L ${enter.x} ${enter.y} Q ${corner.x} ${corner.y} ${leave.x} ${leave.y}`;
  }
  const last = points.at(-1)!;
  return points.length > 1 ? `${path} L ${last.x} ${last.y}` : path;
}

/** Shorten a polyline at its end by `by` pixels (the arrowhead stops short of the port). */
export function trimEnd({
  points,
  by,
}: {
  points: readonly Point[];
  by: number;
}): Point[] {
  if (points.length < 2) return [...points];
  const last = points.at(-1)!;
  const before = points.at(-2)!;
  const length = Math.hypot(last.x - before.x, last.y - before.y);
  if (length <= by)
    return points.slice(0, -1).length > 1 ? points.slice(0, -1) : [...points];
  const ratio = (length - by) / length;
  return [
    ...points.slice(0, -1),
    {
      x: before.x + (last.x - before.x) * ratio,
      y: before.y + (last.y - before.y) * ratio,
    },
  ];
}
