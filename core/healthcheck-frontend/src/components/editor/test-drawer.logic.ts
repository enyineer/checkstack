/**
 * Pure sizing of the editor's bottom test drawer (below 1536px wide). At a
 * 13-inch laptop height (900px) a fixed 45vh drawer left about 100px for the
 * result and hid the editor behind it (final UX critique H4), so the drawer is
 * resizable, starts at 40% of the viewport, can be maximised, and never grows
 * over the page header or shrinks below its own controls.
 * See `test-drawer.logic.test.ts`.
 */

/** Smallest height: header, one control row and a few result lines. */
export const MIN_DRAWER_PX = 220;
/** Room kept above a maximised drawer (app header and the page title). */
export const MAXIMISED_GAP_PX = 96;
/** Default share of the viewport. */
export const DEFAULT_DRAWER_SHARE = 0.4;
/** Step of the keyboard resize (arrow keys on the handle). */
export const DRAWER_KEY_STEP_PX = 40;

/** The tallest the drawer may be in this viewport. */
export function maxDrawerHeight({ viewportHeight }: { viewportHeight: number }): number {
  return Math.max(MIN_DRAWER_PX, Math.floor(viewportHeight - MAXIMISED_GAP_PX));
}

/** Clamp a requested height into the allowed range. */
export function clampDrawerHeight({
  requested,
  viewportHeight,
}: {
  requested: number;
  viewportHeight: number;
}): number {
  return Math.min(maxDrawerHeight({ viewportHeight }), Math.max(MIN_DRAWER_PX, Math.round(requested)));
}

/** The default height for this viewport (40%, clamped). */
export function defaultDrawerHeight({ viewportHeight }: { viewportHeight: number }): number {
  return clampDrawerHeight({ requested: viewportHeight * DEFAULT_DRAWER_SHARE, viewportHeight });
}

/** The height after dragging the top edge to `pointerY` (viewport px). */
export function heightFromPointer({
  pointerY,
  viewportHeight,
}: {
  pointerY: number;
  viewportHeight: number;
}): number {
  return clampDrawerHeight({ requested: viewportHeight - pointerY, viewportHeight });
}

/** The height after an arrow key on the resize handle. */
export function heightFromKey({
  key,
  height,
  viewportHeight,
}: {
  key: string;
  height: number;
  viewportHeight: number;
}): number | undefined {
  switch (key) {
    case "ArrowUp": {
      return clampDrawerHeight({ requested: height + DRAWER_KEY_STEP_PX, viewportHeight });
    }
    case "ArrowDown": {
      return clampDrawerHeight({ requested: height - DRAWER_KEY_STEP_PX, viewportHeight });
    }
    case "Home": {
      return MIN_DRAWER_PX;
    }
    case "End": {
      return maxDrawerHeight({ viewportHeight });
    }
    default: {
      return undefined;
    }
  }
}
