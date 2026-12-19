import type { GridPos } from "@checkstack/dashboards-common";

interface FitItem {
  id: string;
  gridPos: GridPos;
}

function desiredRows({
  item,
  fitted,
}: {
  item: FitItem;
  fitted: ReadonlyMap<string, number>;
}): number {
  return fitted.get(item.id) ?? item.gridPos.h;
}

/**
 * The view-mode layout of a dashboard whose widgets size to their content.
 *
 * Panels are grouped into **row bands**: runs of panels whose vertical spans
 * overlap. Each band takes the height its tallest member needs (a fitted
 * widget's content rows, or a regular panel's stored height); panels that
 * reached the band's bottom in the stored layout are stretched to the new
 * bottom, so neighbours stay aligned; and every later band moves up or down
 * by the change. A band whose members are all empty widgets collapses to zero
 * rows. Horizontal placement is never changed.
 *
 * `fitted` maps a panel id to its content rows (0 = renders nothing); panels
 * without an entry keep their stored height. Pinned by `fit-layout.test.ts`.
 */
export function fitLayout({
  panels,
  fitted,
}: {
  panels: FitItem[];
  fitted: ReadonlyMap<string, number>;
}): Map<string, GridPos> {
  const sorted = panels.toSorted(
    (a, b) => a.gridPos.y - b.gridPos.y || a.gridPos.x - b.gridPos.x,
  );

  // Cluster into bands of vertically overlapping panels.
  const bands: Array<{ top: number; bottom: number; items: FitItem[] }> = [];
  for (const item of sorted) {
    const { y, h } = item.gridPos;
    const band = bands.at(-1);
    if (band && y < band.bottom) {
      band.items.push(item);
      band.bottom = Math.max(band.bottom, y + h);
    } else {
      bands.push({ top: y, bottom: y + h, items: [item] });
    }
  }

  const result = new Map<string, GridPos>();
  let shift = 0;
  for (const band of bands) {
    const storedHeight = band.bottom - band.top;
    // The band needs room for every visible member at its offset.
    const height = Math.max(
      0,
      ...band.items.map((item) => {
        const want = desiredRows({ item, fitted });
        return want === 0 ? 0 : item.gridPos.y - band.top + want;
      }),
    );
    for (const item of band.items) {
      const offset = item.gridPos.y - band.top;
      const want = desiredRows({ item, fitted });
      const reachesBottom = item.gridPos.y + item.gridPos.h === band.bottom;
      const h =
        want === 0 ? 0 : reachesBottom ? Math.max(want, height - offset) : want;
      result.set(item.id, { ...item.gridPos, y: band.top + shift + offset, h });
    }
    shift += height - storedHeight;
  }
  return result;
}

/**
 * Panels the fitted layout collapsed to zero rows (widgets that render
 * nothing, e.g. a Home section the visitor may not see). The grid must hide
 * these explicitly: react-grid-layout keeps rendering an item at its previous
 * pixel height when its `h` drops to 0, while the container shrinks to the
 * fitted size, so the stale cells overflow the page and add a scrollbar. Pure.
 */
export function collapsedPanelIds({
  positions,
}: {
  positions: ReadonlyMap<string, GridPos> | undefined;
}): Set<string> {
  const ids = new Set<string>();
  for (const [id, pos] of positions ?? []) {
    if (pos.h === 0) ids.add(id);
  }
  return ids;
}
