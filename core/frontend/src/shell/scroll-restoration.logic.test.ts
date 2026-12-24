import { describe, expect, it } from "bun:test";
import {
  canScrollTo,
  createScrollPositionStore,
  decideScrollAction,
  mayRestoreFirstEntry,
  scrollPositionKey,
  parseSavedPositions,
  withSavedPosition,
} from "./scroll-restoration.logic";

const base = {
  previousPathname: "/a",
  pathname: "/b",
  hash: "",
  saved: undefined,
} as const;

describe("decideScrollAction", () => {
  it("restores the saved position on back/forward", () => {
    expect(decideScrollAction({ ...base, navigationType: "POP", saved: 640 })).toEqual({
      kind: "restore",
      top: 640,
    });
  });

  it("goes to the top on back/forward without a saved position", () => {
    expect(decideScrollAction({ ...base, navigationType: "POP" })).toEqual({ kind: "top" });
  });

  it("leaves the first render alone (nothing saved, nothing to undo)", () => {
    expect(
      decideScrollAction({ ...base, navigationType: "POP", previousPathname: undefined }),
    ).toEqual({ kind: "none" });
  });

  it("restores after a reload, when the entry's position survived", () => {
    expect(
      decideScrollAction({
        ...base,
        navigationType: "POP",
        previousPathname: undefined,
        saved: 300,
      }),
    ).toEqual({ kind: "restore", top: 300 });
  });

  it("starts a new page at the top", () => {
    expect(decideScrollAction({ ...base, navigationType: "PUSH" })).toEqual({ kind: "top" });
    expect(decideScrollAction({ ...base, navigationType: "REPLACE" })).toEqual({ kind: "top" });
  });

  it("keeps the scroll when only the search or a tab changes on the same path", () => {
    expect(
      decideScrollAction({ ...base, navigationType: "PUSH", pathname: "/a" }),
    ).toEqual({ kind: "none" });
  });

  it("scrolls to a hash target, decoded", () => {
    expect(
      decideScrollAction({ ...base, navigationType: "PUSH", hash: "#section%20one" }),
    ).toEqual({ kind: "hash", id: "section one" });
    expect(
      decideScrollAction({ ...base, navigationType: "PUSH", pathname: "/a", hash: "#x" }),
    ).toEqual({ kind: "hash", id: "x" });
  });

  it("tolerates a malformed hash escape", () => {
    expect(decideScrollAction({ ...base, navigationType: "PUSH", hash: "#%E0%A4%A" })).toEqual({
      kind: "hash",
      id: "%E0%A4%A",
    });
  });

  it("ignores a bare #", () => {
    expect(decideScrollAction({ ...base, navigationType: "PUSH", hash: "#" })).toEqual({
      kind: "top",
    });
  });
});

describe("canScrollTo", () => {
  it("waits until lazy content makes the page tall enough", () => {
    expect(canScrollTo({ top: 900, scrollHeight: 800, clientHeight: 700 })).toBe(false);
    expect(canScrollTo({ top: 900, scrollHeight: 1700, clientHeight: 700 })).toBe(true);
    expect(canScrollTo({ top: 0, scrollHeight: 100, clientHeight: 700 })).toBe(true);
  });
});

describe("saved positions", () => {
  it("parses stored positions and ignores anything malformed", () => {
    expect(parseSavedPositions({ raw: '{"a":10,"b":0}' })).toEqual({ a: 10, b: 0 });
    expect(parseSavedPositions({ raw: '{"a":"x"}' })).toEqual({});
    expect(parseSavedPositions({ raw: '{"a":-1}' })).toEqual({});
    expect(parseSavedPositions({ raw: "not json" })).toEqual({});
    expect(parseSavedPositions({ raw: null })).toEqual({});
  });

  it("keeps the newest entries within the cap", () => {
    let positions: Record<string, number> = {};
    for (const key of ["a", "b", "c"]) {
      positions = withSavedPosition({ positions, key, top: 5, max: 2 });
    }
    expect(Object.keys(positions)).toEqual(["b", "c"]);
    positions = withSavedPosition({ positions, key: "b", top: 9.6, max: 2 });
    expect(positions).toEqual({ c: 5, b: 10 });
  });

  it("persists to storage and survives a reload", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
    createScrollPositionStore({ storage }).set({ key: "k1", top: 420 });
    expect(createScrollPositionStore({ storage }).get("k1")).toBe(420);
    expect(createScrollPositionStore({ storage }).get("missing")).toBeUndefined();
  });

  it("still works in memory when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    const store = createScrollPositionStore({ storage });
    store.set({ key: "k", top: 7 });
    expect(store.get("k")).toBe(7);
  });
});

describe("mayRestoreFirstEntry", () => {
  it("starts an address that is opened again at the top, a reload where it was", () => {
    const first = { previousPathname: undefined };
    expect(mayRestoreFirstEntry({ ...first, pageLoad: "navigate" })).toBe(false);
    expect(mayRestoreFirstEntry({ ...first, pageLoad: "reload" })).toBe(true);
    expect(mayRestoreFirstEntry({ ...first, pageLoad: "back_forward" })).toBe(true);
    expect(mayRestoreFirstEntry({ ...first, pageLoad: undefined })).toBe(true);
  });

  it("leaves back/forward inside the app alone", () => {
    expect(mayRestoreFirstEntry({ previousPathname: "/a", pageLoad: "navigate" })).toBe(true);
  });
});

describe("scrollPositionKey", () => {
  it("keeps two addresses opened in one tab apart, and a reload together", () => {
    const home = scrollPositionKey({ key: "default", pathname: "/", search: "?scope=all" });
    const profile = scrollPositionKey({ key: "default", pathname: "/settings/profile", search: "" });
    expect(home).not.toBe(profile);
    expect(scrollPositionKey({ key: "default", pathname: "/", search: "?scope=all" })).toBe(home);
  });

  it("uses the entry's own key after a navigation inside the app", () => {
    expect(scrollPositionKey({ key: "k3x", pathname: "/", search: "" })).toBe("k3x");
  });
});
