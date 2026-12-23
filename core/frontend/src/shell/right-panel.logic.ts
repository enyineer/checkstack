/** URL param naming the open right-hand panel (one at a time). */
export const PANEL_PARAM = "panel";

/** Next search params after toggling panel `id` (open it, or close it). */
export function togglePanelParams({
  params,
  id,
}: {
  params: URLSearchParams;
  id: string;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  if (next.get(PANEL_PARAM) === id) next.delete(PANEL_PARAM);
  else next.set(PANEL_PARAM, id);
  return next;
}

/** Search params with the panel closed, and the params it owns removed. */
export function closePanelParams({
  params,
  keepParams = [],
}: {
  params: URLSearchParams;
  keepParams?: readonly string[];
}): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete(PANEL_PARAM);
  for (const key of keepParams) next.delete(key);
  return next;
}

/**
 * The open panel's own URL params (`panel` plus the ones it declares in
 * `keepParams`), serialized, so they can be carried to the next page.
 * `undefined` while no panel is open.
 */
export function pickPanelParams({
  params,
  keepParams = [],
}: {
  params: URLSearchParams;
  keepParams?: readonly string[];
}): string | undefined {
  const id = params.get(PANEL_PARAM);
  if (id === null) return undefined;
  const picked = new URLSearchParams({ [PANEL_PARAM]: id });
  for (const key of keepParams) {
    const value = params.get(key);
    if (value !== null) picked.set(key, value);
  }
  return picked.toString();
}

/**
 * The panel params to carry onto the current URL, if any. A docked panel
 * stays open while the person moves around: a link to another page leaves
 * `?panel=` out, so the shell puts the panel that was open back. Not after
 * Back/Forward (POP): that restores a history entry as it was. An explicit
 * close clears `open` first, so it is never undone.
 */
export function panelParamsToCarry({
  params,
  navigationType,
  open,
}: {
  params: URLSearchParams;
  navigationType: "POP" | "PUSH" | "REPLACE";
  /** The panel params of the last URL with an open panel. */
  open: string | undefined;
}): string | undefined {
  if (open === undefined || navigationType === "POP") return undefined;
  if (params.has(PANEL_PARAM)) return undefined;
  return open;
}

/** `params` with the carried panel params added. */
export function withPanelParams({
  params,
  carried,
}: {
  params: URLSearchParams;
  carried: string;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, value] of new URLSearchParams(carried)) next.set(key, value);
  return next;
}

/**
 * Whether a keyboard event matches a shortcut like `mod+j` (`mod` is Cmd on
 * macOS and Ctrl elsewhere; either is accepted).
 */
export function matchesShortcut({
  shortcut,
  event,
}: {
  shortcut: string;
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;
}): boolean {
  const parts = shortcut.toLowerCase().split("+");
  const key = parts.at(-1);
  if (key === undefined || event.key.toLowerCase() !== key) return false;
  const wantsMod = parts.includes("mod");
  const wantsShift = parts.includes("shift");
  const wantsAlt = parts.includes("alt");
  const hasMod = event.metaKey || event.ctrlKey;
  return (
    hasMod === wantsMod &&
    event.shiftKey === wantsShift &&
    event.altKey === wantsAlt
  );
}

/**
 * Classes of the docked panel. Below `sm` it covers the viewport (full width),
 * from `sm` up it is a 380px column; it is never wider than its container, so
 * it cannot run off the right edge of a narrow screen.
 */
export const DOCKED_PANEL_CLASS =
  "flex w-[380px] max-w-full shrink-0 flex-col border-l border-border bg-surface max-lg:sticky max-lg:top-[var(--shell-top-offset)] max-lg:h-[calc(100dvh-var(--shell-top-offset))] max-lg:self-start max-sm:fixed max-sm:inset-0 max-sm:z-40 max-sm:w-full";

/** What the shell renders for an open panel. */
export type PanelPresentation = "docked" | "sheet" | "bottom-dock";

/**
 * How an open panel is shown at the current width. `isMobile` is below `md`
 * (768px), `isNarrow` below `lg` (1024px). A `bottom-dock` panel docks to the
 * bottom edge across the whole narrow range: at tablet widths a 380px column
 * beside the sidebar would leave the page a sliver. A `sheet` panel keeps the
 * historic behaviour: modal below `md`, a docked column above.
 */
export function resolvePanelPresentation({
  mobilePresentation,
  isMobile,
  isNarrow,
}: {
  mobilePresentation: "sheet" | "bottom-dock";
  isMobile: boolean;
  isNarrow: boolean;
}): PanelPresentation {
  if (mobilePresentation === "bottom-dock" && isNarrow) return "bottom-dock";
  return isMobile ? "sheet" : "docked";
}

/** Share of the viewport height an expanded bottom dock may cover. */
export const BOTTOM_DOCK_MAX_HEIGHT = "45dvh";

/** CSS variable the dock publishes: its height, so the page can pad for it. */
export const BOTTOM_DOCK_HEIGHT_VAR = "--shell-bottom-dock";

/**
 * Classes of the bottom dock: a NON-modal, OPAQUE card fixed to the bottom
 * edge (no backdrop), clear of the home indicator, never taller than 45% of
 * the viewport. Below the sidebar drawer (z-50) and the tour ring (z-60).
 */
export const BOTTOM_DOCK_CLASS =
  "fixed inset-x-0 bottom-0 z-40 flex flex-col rounded-t-lg border-t border-border bg-card shadow-float pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] max-h-[45dvh] [--page-gutter:0px] [--shell-top-offset:0px]";
