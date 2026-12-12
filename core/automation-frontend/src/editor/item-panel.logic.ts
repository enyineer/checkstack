/**
 * Pure sizing and selection rules for the editor's item panel (the docked
 * side panel on desktop, the bottom sheet on small screens). Kept free of
 * React and DOM so they are unit-tested directly.
 */

/** Narrowest the docked panel gets (px). */
export const PANEL_MIN_WIDTH = 320;
/** Widest the docked panel gets (px), before the viewport cap. */
export const PANEL_MAX_WIDTH = 960;
/** Width before the user ever resized it (px). */
export const PANEL_DEFAULT_WIDTH = 460;
/** Share of the viewport the panel may take at most. */
export const PANEL_MAX_VIEWPORT_SHARE = 0.6;
/** Arrow-key resize step (px); Shift multiplies it. */
export const PANEL_KEY_STEP = 16;
export const PANEL_KEY_STEP_LARGE = 64;
/** localStorage key the width is remembered under. */
export const PANEL_WIDTH_STORAGE_KEY = "checkstack.automation-editor.panel-width";

/** Upper bound for the given viewport width (never below the minimum). */
export function maxPanelWidth({ viewportWidth }: { viewportWidth: number }): number {
  return Math.max(
    PANEL_MIN_WIDTH,
    Math.min(PANEL_MAX_WIDTH, Math.floor(viewportWidth * PANEL_MAX_VIEWPORT_SHARE)),
  );
}

/** Clamp a width into `[min, max(viewport)]`. Non-finite input -> default. */
export function clampPanelWidth({
  width,
  viewportWidth,
}: {
  width: number;
  viewportWidth: number;
}): number {
  const max = maxPanelWidth({ viewportWidth });
  const value = Number.isFinite(width) ? width : PANEL_DEFAULT_WIDTH;
  return Math.round(Math.min(max, Math.max(PANEL_MIN_WIDTH, value)));
}

/** Minimal storage surface (localStorage, or a fake in tests). */
export interface WidthStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** Read the remembered width; a missing or corrupt value gives the default. */
export function loadPanelWidth({
  storage,
  viewportWidth,
}: {
  storage: WidthStorage | undefined;
  viewportWidth: number;
}): number {
  let stored: number | undefined;
  try {
    const raw = storage?.getItem(PANEL_WIDTH_STORAGE_KEY);
    const parsed = raw == null ? Number.NaN : Number.parseInt(raw, 10);
    stored = Number.isFinite(parsed) ? parsed : undefined;
  } catch {
    stored = undefined;
  }
  return clampPanelWidth({
    width: stored ?? PANEL_DEFAULT_WIDTH,
    viewportWidth,
  });
}

/** Remember a width. Storage errors (private mode, quota) are ignored. */
export function savePanelWidth({
  storage,
  width,
}: {
  storage: WidthStorage | undefined;
  width: number;
}): void {
  try {
    storage?.setItem(PANEL_WIDTH_STORAGE_KEY, String(Math.round(width)));
  } catch {
    // Not remembering the width is harmless.
  }
}

/**
 * Keyboard resize for the separator on the panel's LEFT edge: ArrowLeft moves
 * the edge left (wider), ArrowRight narrower, Home / End jump to the minimum /
 * maximum. Returns undefined for keys the handle does not handle.
 */
export function keyboardResize({
  key,
  shiftKey,
  width,
  viewportWidth,
}: {
  key: string;
  shiftKey: boolean;
  width: number;
  viewportWidth: number;
}): number | undefined {
  const step = shiftKey ? PANEL_KEY_STEP_LARGE : PANEL_KEY_STEP;
  switch (key) {
    case "ArrowLeft": {
      return clampPanelWidth({ width: width + step, viewportWidth });
    }
    case "ArrowRight": {
      return clampPanelWidth({ width: width - step, viewportWidth });
    }
    case "Home": {
      return PANEL_MIN_WIDTH;
    }
    case "End": {
      return maxPanelWidth({ viewportWidth });
    }
    default: {
      return undefined;
    }
  }
}

/** Width while dragging the left edge from `startX` (with `startWidth`) to `x`. */
export function dragResize({
  startX,
  startWidth,
  x,
  viewportWidth,
}: {
  startX: number;
  startWidth: number;
  x: number;
  viewportWidth: number;
}): number {
  return clampPanelWidth({ width: startWidth + (startX - x), viewportWidth });
}

/** Bottom-sheet heights as a share of the viewport height. */
export const SHEET_SNAP_POINTS = [0.4, 0.7, 0.92] as const;
export const SHEET_DEFAULT_SNAP = 1;

/** Index of the snap point closest to a dragged height share. */
export function nearestSnapIndex({ share }: { share: number }): number {
  let best = 0;
  for (const [index, point] of SHEET_SNAP_POINTS.entries()) {
    if (Math.abs(point - share) < Math.abs(SHEET_SNAP_POINTS[best]! - share)) {
      best = index;
    }
  }
  return best;
}

/** Keyboard on the sheet handle: ArrowUp taller, ArrowDown shorter. */
export function keyboardSnap({
  key,
  index,
}: {
  key: string;
  index: number;
}): number | undefined {
  const last = SHEET_SNAP_POINTS.length - 1;
  switch (key) {
    case "ArrowUp": {
      return Math.min(last, index + 1);
    }
    case "ArrowDown": {
      return Math.max(0, index - 1);
    }
    case "Home": {
      return 0;
    }
    case "End": {
      return last;
    }
    default: {
      return undefined;
    }
  }
}

/** One open level of the panel: the item and the row that opened it. */
export interface PanelFrame {
  /** Unique id of the item whose editor is shown. */
  itemId: string;
  /** `data-action-id` of the row, so focus can return to it on close. */
  rowId: string;
}

/**
 * Open an item at a depth: depth 0 is a row in the automation itself, depth
 * N a row inside the editor shown at level N. Opening replaces that level and
 * drops everything deeper (drill-down, not a stack of overlays). Opening the
 * already-open item at that level is a no-op.
 */
export function openAtDepth({
  stack,
  depth,
  frame,
}: {
  stack: readonly PanelFrame[];
  depth: number;
  frame: PanelFrame;
}): PanelFrame[] {
  const base = stack.slice(0, Math.max(0, depth));
  if (stack[depth]?.itemId === frame.itemId) return [...base, stack[depth]!];
  return [...base, frame];
}

/** Close the level at `depth` and everything deeper. */
export function closeFromDepth({
  stack,
  depth,
}: {
  stack: readonly PanelFrame[];
  depth: number;
}): PanelFrame[] {
  return stack.slice(0, Math.max(0, depth));
}

/**
 * Drop an item that no longer exists (deleted, or its list was replaced by an
 * undo) together with everything opened from it.
 */
export function pruneMissing({
  stack,
  isMounted,
}: {
  stack: readonly PanelFrame[];
  isMounted: (itemId: string) => boolean;
}): PanelFrame[] {
  const firstMissing = stack.findIndex((frame) => !isMounted(frame.itemId));
  return firstMissing === -1 ? [...stack] : stack.slice(0, firstMissing);
}

/**
 * Breadcrumb hint for a nested action from its path slot, using the same words
 * as the composite editors ("When (branch 2)", "Else (optional)").
 */
export function viaLabelFor({
  slot,
  whenIndex,
}: {
  slot: string;
  whenIndex?: number;
}): string | undefined {
  switch (slot) {
    case "choose-when": {
      return `Branch ${(whenIndex ?? 0) + 1}`;
    }
    case "choose-else": {
      return "Else";
    }
    default: {
      return undefined;
    }
  }
}
