import { useEffect, useMemo, useRef, useState } from "react";

/** One page of a newest-first list. */
export interface ListPage<Item, Cursor> {
  items: readonly Item[];
  nextCursor: Cursor | null;
}

/** The list as it stood when the user went back in time, and all loaded since. */
interface HeldList<Item, Cursor> {
  resetKey: string;
  items: Item[];
  cursor: Cursor | null;
}

/** `page` added after `items`, without the items that are there already. */
export function appendPage<Item>({
  items,
  page,
  getKey,
}: {
  items: readonly Item[];
  page: readonly Item[];
  getKey: (item: Item) => string;
}): Item[] {
  const seen = new Set(items.map((item) => getKey(item)));
  const merged = [...items];
  for (const item of page) {
    const key = getKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

export interface OlderPages<Item> {
  /** What the list shows, newest first and without gaps. */
  items: Item[];
  hasOlder: boolean;
  loading: boolean;
  /** The last page could not be loaded. */
  error: unknown;
  loadOlder: () => Promise<void>;
  /** Newer items arrived while the list stands still for the older pages. */
  hasNewer: boolean;
  /** Drop the older pages and follow the newest page again. */
  showNewest: () => void;
}

/**
 * "Load older" for a list whose newest page refreshes by itself.
 *
 * The list follows the newest page until an older one is loaded. From then on it
 * stands still: a refreshed newest page would move on and leave a gap before the
 * older pages, or push away what the user reads. New items are announced
 * (`hasNewer`) and shown on request.
 *
 * `resetKey` names what the user chose: the filters and the PICKED time range.
 * Never put the resolved dates in it, they move with every refresh.
 */
export function useOlderPages<Item, Cursor>({
  resetKey,
  newest,
  isCurrent,
  getKey,
  load,
}: {
  resetKey: string;
  newest: ListPage<Item, Cursor> | undefined;
  /** False while `newest` still belongs to the previous filters. */
  isCurrent: boolean;
  getKey: (item: Item) => string;
  load: (cursor: Cursor) => Promise<ListPage<Item, Cursor>>;
}): OlderPages<Item> {
  const [stored, setStored] = useState<HeldList<Item, Cursor> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // An answer counts only when nothing was reset since its request.
  const generation = useRef(0);
  const currentKey = useRef<string | null>(null);

  const reset = () => {
    generation.current += 1;
    setStored(null);
    setLoading(false);
    setError(null);
  };
  useEffect(reset, [resetKey]);
  useEffect(() => {
    if (isCurrent) currentKey.current = resetKey;
  }, [isCurrent, resetKey]);

  // The render right after a change comes before the effect above.
  const held = stored?.resetKey === resetKey ? stored : null;
  const items = useMemo(() => {
    if (!held) return [...(newest?.items ?? [])];
    // An item that is still on the newest page can have changed (a trace that
    // is not complete yet).
    const fresh = new Map(
      (newest?.items ?? []).map((item) => [getKey(item), item]),
    );
    return held.items.map((item) => fresh.get(getKey(item)) ?? item);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `getKey` is a pure function of the item
  }, [held, newest]);
  const hasNewer = useMemo(() => {
    if (!held || !newest) return false;
    const known = new Set(held.items.map((item) => getKey(item)));
    return newest.items.some((item) => !known.has(getKey(item)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `getKey` is a pure function of the item
  }, [held, newest]);
  const cursor = held ? held.cursor : (newest?.nextCursor ?? null);

  const loadOlder = async () => {
    // The page of the previous filters has a cursor that fits only those.
    const belongs = held !== null || currentKey.current === resetKey;
    if (loading || cursor === null || !belongs) return;
    const request = generation.current;
    setLoading(true);
    setError(null);
    try {
      const page = await load(cursor);
      if (request !== generation.current) return;
      setStored({
        resetKey,
        items: appendPage({ items, page: page.items, getKey }),
        cursor: page.nextCursor,
      });
    } catch (error_) {
      if (request === generation.current) setError(error_);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  };

  return {
    items,
    hasOlder: cursor !== null,
    loading,
    error,
    loadOlder,
    hasNewer,
    showNewest: reset,
  };
}
