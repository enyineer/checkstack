/**
 * Client-side keys that follow an item of an editor list (a trigger, a
 * condition, a step) across edits, deletes, reorders and undo, without
 * writing anything into the definition or the YAML.
 *
 * Matching, in order:
 *  1. Identity: an object seen before keeps the key it had. Deletes and
 *     reorders keep the other items' objects, and undo restores earlier
 *     objects, so they find their key again (`memory` remembers every object
 *     a key was given to).
 *  2. Position: an item edited in place is a new object at the same index;
 *     it inherits the key the previous list had at that index, if that key is
 *     not claimed by an item matched in step 1.
 *  3. Otherwise a new key (an added item, or a re-parsed YAML list that grew).
 *
 * Primitives (a condition written as an expression string) match an equal
 * value of the previous list first, then by position.
 */

export interface StableKeyState {
  items: readonly unknown[];
  keys: readonly string[];
}

export function assignStableKeys({
  items,
  previous,
  memory,
  newKey,
}: {
  items: readonly unknown[];
  previous: StableKeyState;
  memory: WeakMap<object, string>;
  newKey: () => string;
}): string[] {
  const keys: Array<string | undefined> = Array.from({ length: items.length });
  const used = new Set<string>();

  for (const [index, item] of items.entries()) {
    let known: string | undefined;
    if (typeof item === "object" && item !== null) {
      known = memory.get(item);
    } else {
      // A primitive matches an equal value of the previous list.
      const match = previous.items.findIndex(
        (old, oldIndex) =>
          Object.is(old, item) &&
          previous.keys[oldIndex] !== undefined &&
          !used.has(previous.keys[oldIndex]!),
      );
      known = match === -1 ? undefined : previous.keys[match];
    }
    if (known !== undefined && !used.has(known)) {
      keys[index] = known;
      used.add(known);
    }
  }

  for (const [index] of items.entries()) {
    if (keys[index] !== undefined) continue;
    const positional = previous.keys[index];
    if (positional !== undefined && !used.has(positional)) {
      keys[index] = positional;
      used.add(positional);
    }
  }

  const result = keys.map((key) => {
    if (key !== undefined) return key;
    const fresh = newKey();
    used.add(fresh);
    return fresh;
  });

  for (const [index, item] of items.entries()) {
    if (typeof item === "object" && item !== null) memory.set(item, result[index]!);
  }
  return result;
}
