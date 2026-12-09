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

/** Search params with the panel closed. */
export function closePanelParams({
  params,
}: {
  params: URLSearchParams;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete(PANEL_PARAM);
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
  "flex w-[380px] max-w-full shrink-0 flex-col border-l border-border bg-surface max-sm:fixed max-sm:inset-0 max-sm:z-40 max-sm:w-full";
