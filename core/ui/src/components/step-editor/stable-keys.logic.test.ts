import { describe, expect, it } from "bun:test";
import { assignStableKeys, type StableKeyState } from "./stable-keys.logic";

/** Run successive lists through the assigner like re-renders do. */
function keyer() {
  const memory = new WeakMap<object, string>();
  let counter = 0;
  let previous: StableKeyState = { items: [], keys: [] };
  return (items: readonly unknown[]) => {
    const keys = assignStableKeys({
      items,
      previous,
      memory,
      newKey: () => `k${++counter}`,
    });
    previous = { items, keys };
    return keys;
  };
}

describe("assignStableKeys", () => {
  const a = { name: "a" };
  const b = { name: "b" };
  const c = { name: "c" };

  it("keeps keys when a row above is deleted", () => {
    const keysOf = keyer();
    expect(keysOf([a, b, c])).toEqual(["k1", "k2", "k3"]);
    expect(keysOf([b, c])).toEqual(["k2", "k3"]);
  });

  it("keys follow items through a reorder", () => {
    const keysOf = keyer();
    keysOf([a, b, c]);
    expect(keysOf([c, a, b])).toEqual(["k3", "k1", "k2"]);
  });

  it("an item edited in place keeps its key", () => {
    const keysOf = keyer();
    keysOf([a, b]);
    expect(keysOf([a, { ...b, name: "b2" }])).toEqual(["k1", "k2"]);
  });

  it("undo restoring earlier objects restores their keys", () => {
    const keysOf = keyer();
    keysOf([a, b, c]);
    keysOf([b, c]); // delete a
    expect(keysOf([a, b, c])).toEqual(["k1", "k2", "k3"]); // undo
  });

  it("an edit then a delete above, then undo of both, keeps the item's key", () => {
    const keysOf = keyer();
    keysOf([a, b]);
    const b2 = { ...b, name: "b2" };
    keysOf([a, b2]);
    expect(keysOf([b2])).toEqual(["k2"]);
    expect(keysOf([a, b2])).toEqual(["k1", "k2"]);
    expect(keysOf([a, b])).toEqual(["k1", "k2"]);
  });

  it("gives added items new keys and never duplicates a key", () => {
    const keysOf = keyer();
    keysOf([a]);
    const keys = keysOf([a, a, b]);
    expect(keys[0]).toBe("k1");
    expect(new Set(keys).size).toBe(3);
  });

  it("matches primitives by value first, then by position", () => {
    const keysOf = keyer();
    expect(keysOf(["x", "y"])).toEqual(["k1", "k2"]);
    expect(keysOf(["y"])).toEqual(["k2"]); // delete above
    expect(keysOf(["y2"])).toEqual(["k2"]); // typed in place
  });
});
