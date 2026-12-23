import React from "react";
import { assignStableKeys, type StableKeyState } from "./stable-keys.logic";

/** @perCopy React keys, compared only within one list. */
let keyCounter = 0;
const nextKey = (prefix: string): string => {
  keyCounter += 1;
  return `${prefix}-${keyCounter}`;
};

/**
 * Stable client-side keys for the items of an editor list (see
 * `stable-keys.logic.ts`). `claim({ item, index })` hands out the key an item WILL get
 * before it is rendered, so a just-added item can be opened in the panel in
 * the same event.
 */
export function useStableKeys<T>({
  items,
  prefix,
}: {
  items: readonly T[];
  prefix: string;
}): {
  keys: string[];
  claim: (args: { item: T; index: number }) => string;
} {
  const memory = React.useRef(new WeakMap<object, string>());
  const state = React.useRef<StableKeyState>({ items: [], keys: [] });

  const keys = React.useMemo(() => {
    const assigned = assignStableKeys({
      items,
      previous: state.current,
      memory: memory.current,
      newKey: () => nextKey(prefix),
    });
    state.current = { items, keys: assigned };
    return assigned;
  }, [items, prefix]);

  const claim = React.useCallback(
    ({ item, index }: { item: T; index: number }) => {
      if (typeof item === "object" && item !== null) {
        const existing = memory.current.get(item);
        if (existing) return existing;
      }
      const key = nextKey(prefix);
      if (typeof item === "object" && item !== null) memory.current.set(item, key);
      // Also reserve the slot, for primitives (an expression condition) that
      // can only be matched by position.
      const reserved = [...state.current.keys];
      if (reserved[index] === undefined) {
        reserved[index] = key;
        state.current = { items: state.current.items, keys: reserved };
      }
      return key;
    },
    [prefix],
  );

  return { keys, claim };
}
