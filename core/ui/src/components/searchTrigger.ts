/**
 * Single source of truth for the global search/command trigger's copy and
 * keyboard shortcut hint, shared by every affordance that opens the search
 * dialog. Keeping these in one
 * place prevents the trigger's wording and shortcut hint from drifting apart.
 */

/** Compact placeholder used by the navbar trigger. */
export const SEARCH_TRIGGER_LABEL = "Search...";

/** Modifier key glyph/word for the shortcut hint, by platform. */
export const SEARCH_SHORTCUT_KEY = "K";

/**
 * Whether the current platform uses the Cmd (⌘) modifier. Returns false during
 * SSR / when `navigator` is unavailable so the non-Mac hint is rendered.
 */
export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.userAgent);
