import {
  DASHBOARD_GRID_COLUMNS,
  type GridPos,
  type Panel,
} from "@checkstack/dashboards-common";

/** A fresh, collision-free panel id. */
export function newPanelId({ existing }: { existing: Iterable<string> }): string {
  const taken = new Set(existing);
  let id = "";
  do {
    id = `panel-${Math.random().toString(36).slice(2, 8)}`;
  } while (taken.has(id));
  return id;
}

function overlaps(a: GridPos, b: GridPos): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * First free slot (scanning rows top-down, columns left-right) that fits a
 * `w x h` panel without overlapping existing panels.
 */
export function findFreePosition({
  panels,
  w,
  h,
}: {
  panels: Array<Pick<Panel, "gridPos">>;
  w: number;
  h: number;
}): GridPos {
  const width = Math.min(Math.max(1, w), DASHBOARD_GRID_COLUMNS);
  const bottom = Math.max(0, ...panels.map((p) => p.gridPos.y + p.gridPos.h));
  for (let y = 0; y <= bottom; y++) {
    for (let x = 0; x + width <= DASHBOARD_GRID_COLUMNS; x++) {
      const candidate = { x, y, w: width, h };
      if (!panels.some((p) => overlaps(p.gridPos, candidate))) return candidate;
    }
  }
  return { x: 0, y: bottom, w: width, h };
}

/** Add a panel at the first free position. */
export function addPanel({
  panels,
  panel,
}: {
  panels: Panel[];
  panel: Omit<Panel, "gridPos"> & { gridPos: Pick<GridPos, "w" | "h"> };
}): Panel[] {
  const gridPos = findFreePosition({
    panels,
    w: panel.gridPos.w,
    h: panel.gridPos.h,
  });
  return [...panels, { ...panel, gridPos }];
}

/** Duplicate a panel next to (or below) the original. */
export function duplicatePanel({
  panels,
  panelId,
}: {
  panels: Panel[];
  panelId: string;
}): Panel[] {
  const source = panels.find((p) => p.id === panelId);
  if (!source) return panels;
  const copy: Panel = {
    ...structuredClone(source),
    id: newPanelId({ existing: panels.map((p) => p.id) }),
    title: source.title ? `${source.title} (copy)` : "",
  };
  return addPanel({ panels, panel: copy });
}

/** Replace one panel by id. */
export function replacePanel({
  panels,
  panel,
}: {
  panels: Panel[];
  panel: Panel;
}): Panel[] {
  return panels.map((p) => (p.id === panel.id ? panel : p));
}

/** Apply grid positions reported by the layout engine (unknown ids ignored). */
export function applyLayout({
  panels,
  layout,
}: {
  panels: Panel[];
  layout: ReadonlyArray<{ i: string; x: number; y: number; w: number; h: number }>;
}): Panel[] {
  const byId = new Map(layout.map((l) => [l.i, l]));
  let changed = false;
  const next = panels.map((p) => {
    const l = byId.get(p.id);
    if (!l) return p;
    if (l.x === p.gridPos.x && l.y === p.gridPos.y && l.w === p.gridPos.w && l.h === p.gridPos.h) {
      return p;
    }
    changed = true;
    return { ...p, gridPos: { x: l.x, y: l.y, w: l.w, h: l.h } };
  });
  return changed ? next : panels;
}

/** Panels in reading order (top-down, left-right) - used for mobile stacking. */
export function sortPanelsForReading({ panels }: { panels: Panel[] }): Panel[] {
  return panels.toSorted((a, b) => a.gridPos.y - b.gridPos.y || a.gridPos.x - b.gridPos.x);
}

/** Next free query refId (A, B, ... Z, AA, ...). */
export function nextRefId({ existing }: { existing: Iterable<string> }): string {
  const taken = new Set(existing);
  for (let i = 0; ; i++) {
    let n = i;
    let id = "";
    do {
      id = String.fromCodePoint(65 + (n % 26)) + id;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    if (!taken.has(id)) return id;
  }
}
