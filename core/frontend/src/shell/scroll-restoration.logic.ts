import { z } from "zod";

/** What to do with the page scroll after a navigation. */
export type ScrollAction =
  | { kind: "none" }
  | { kind: "top" }
  | { kind: "restore"; top: number }
  | { kind: "hash"; id: string };

export type NavigationKind = "POP" | "PUSH" | "REPLACE";

function hashTarget({ hash }: { hash: string }): string | undefined {
  if (hash.length <= 1) return undefined;
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
}

/**
 * Decide the scroll after a navigation:
 *
 * - back/forward (POP) restores the position saved for that history entry;
 * - a new entry on ANOTHER path goes to the top (a hash scrolls to its target);
 * - a new entry on the SAME path (a filter, tab or search-param change) keeps
 *   the scroll, so adjusting a page does not throw the reader to the top.
 */
export function decideScrollAction({
  navigationType,
  previousPathname,
  pathname,
  hash,
  saved,
}: {
  navigationType: NavigationKind;
  /** The path before this navigation; undefined on the first render. */
  previousPathname: string | undefined;
  pathname: string;
  hash: string;
  /** The scroll saved for this history entry, if any. */
  saved: number | undefined;
}): ScrollAction {
  if (navigationType === "POP") {
    if (saved !== undefined) return { kind: "restore", top: saved };
    const id = hashTarget({ hash });
    if (id !== undefined) return { kind: "hash", id };
    return previousPathname === undefined ? { kind: "none" } : { kind: "top" };
  }
  const id = hashTarget({ hash });
  if (id !== undefined) return { kind: "hash", id };
  if (previousPathname !== pathname) return { kind: "top" };
  return { kind: "none" };
}

/** True when the page is tall enough to scroll to `top` (lazy content has arrived). */
export function canScrollTo({
  top,
  scrollHeight,
  clientHeight,
}: {
  top: number;
  scrollHeight: number;
  clientHeight: number;
}): boolean {
  return Math.max(0, scrollHeight - clientHeight) >= top - 1;
}

/**
 * Whether a saved place may be used. An address somebody opens again (typed, a
 * bookmark, a link from another site) starts at the top like any page; only a
 * reload or back/forward returns to where the reader was.
 */
export function mayRestoreFirstEntry({
  previousPathname,
  pageLoad,
}: {
  /** The path before this navigation; undefined on the first render. */
  previousPathname: string | undefined;
  /** How the browser loaded the page (`PerformanceNavigationTiming.type`). */
  pageLoad: string | undefined;
}): boolean {
  return previousPathname !== undefined || pageLoad !== "navigate";
}

/** The key React Router gives the first entry of EVERY page load. */
const FIRST_ENTRY_KEY = "default";

/**
 * The key a scroll position is saved under: the history entry's own key. The
 * first entry of a page load has the same key for every address, so it carries
 * the address too: a reload returns to its place, and another address opened in
 * the same tab does not start at the place of the page before it.
 */
export function scrollPositionKey({
  key,
  pathname,
  search,
}: {
  key: string;
  pathname: string;
  search: string;
}): string {
  return key === FIRST_ENTRY_KEY ? `${key}:${pathname}${search}` : key;
}

const POSITIONS_STORAGE_KEY = "checkstack.shell-scroll";
const MAX_SAVED_POSITIONS = 100;
const PositionsSchema = z.record(z.string(), z.number().finite().nonnegative());

/** Parse the persisted positions; anything malformed is an empty map. */
export function parseSavedPositions({
  raw,
}: {
  raw: string | null | undefined;
}): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = PositionsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** Add one entry, dropping the oldest beyond the cap (insertion order). */
export function withSavedPosition({
  positions,
  key,
  top,
  max = MAX_SAVED_POSITIONS,
}: {
  positions: Record<string, number>;
  key: string;
  top: number;
  max?: number;
}): Record<string, number> {
  const next: Record<string, number> = { ...positions };
  delete next[key];
  next[key] = Math.max(0, Math.round(top));
  const keys = Object.keys(next);
  for (const stale of keys.slice(0, Math.max(0, keys.length - max))) {
    delete next[stale];
  }
  return next;
}

interface PositionStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** Positions per history entry, kept for the tab session (survives a reload). */
export function createScrollPositionStore({
  storage,
}: {
  storage: PositionStorage | undefined;
}): {
  get: (key: string) => number | undefined;
  set: (args: { key: string; top: number }) => void;
} {
  let cache: Record<string, number> | undefined;
  const load = (): Record<string, number> => {
    if (cache) return cache;
    let raw: string | null = null;
    try {
      raw = storage?.getItem(POSITIONS_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    cache = parseSavedPositions({ raw });
    return cache;
  };
  return {
    get: (key) => load()[key],
    set: ({ key, top }) => {
      cache = withSavedPosition({ positions: load(), key, top });
      try {
        storage?.setItem(POSITIONS_STORAGE_KEY, JSON.stringify(cache));
      } catch {
        // Storage full or blocked: the in-memory map still serves this tab.
      }
    },
  };
}
