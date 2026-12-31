import { afterEach, describe, it, expect, spyOn } from "bun:test";
import { slotContextEquals } from "./components/ExtensionSlot";
import {
  findUnstableContextKeys,
  resetUnstableContextWarnings,
  slotContextUnchanged,
  warnOnUnstableSlotContext,
} from "./slot-context";
import { createSlot } from "./slots";

/**
 * Regression guard for the per-row slot re-render storm: `ExtensionSlot`
 * renders every extension through a memoized component whose bail-out is
 * `slotContextEquals` - value-level equality over the (inline-constructed)
 * context object. If this comparator regresses to identity comparison, every
 * parent render re-runs every filler's hook tree again (on the catalog
 * manager: rows x fillers x auth/query hooks - the GC-dominated main-thread
 * storm this fixed). Sibling of `orpc-client-cache.test.ts`, which guards the
 * previous storm of the same shape.
 */
describe("slotContextEquals", () => {
  it("treats a fresh object with identical values as equal (the inline-context case)", () => {
    const visibleSystemIds = ["sys-1", "sys-2"]; // memoized at the call site
    const a = { systemId: "sys-1", systemName: "Payments", visibleSystemIds };
    const b = { systemId: "sys-1", systemName: "Payments", visibleSystemIds };
    expect(slotContextEquals(a, b)).toBe(true);
  });

  it("detects a changed value", () => {
    expect(
      slotContextEquals({ systemId: "sys-1" }, { systemId: "sys-2" }),
    ).toBe(false);
  });

  it("compares arrays/objects by IDENTITY (call sites must memoize them)", () => {
    // A rebuilt array defeats the bail-out by design - the comparator cannot
    // know the call site's semantics. Keeping this shallow (not deep) is what
    // makes the memo safe and cheap.
    expect(
      slotContextEquals(
        { visibleSystemIds: ["sys-1"] },
        { visibleSystemIds: ["sys-1"] },
      ),
    ).toBe(false);
  });

  it("detects added/removed/renamed keys", () => {
    expect(slotContextEquals({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(slotContextEquals({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    expect(slotContextEquals({ a: undefined }, { b: undefined })).toBe(false);
  });

  it("handles undefined contexts (context-less slots)", () => {
    expect(slotContextEquals(undefined, undefined)).toBe(true);
    expect(slotContextEquals({ a: 1 }, undefined)).toBe(false);
    expect(slotContextEquals(undefined, { a: 1 })).toBe(false);
  });

  it("treats NaN as equal to itself and distinguishes +0/-0 (Object.is semantics)", () => {
    expect(slotContextEquals({ v: Number.NaN }, { v: Number.NaN })).toBe(true);
    expect(slotContextEquals({ v: 0 }, { v: -0 })).toBe(false);
  });
});

describe("slotContextUnchanged with a contextKey (per-row slots)", () => {
  type Row = { system: { id: string; updatedAt: string }; status?: string };
  const RowSlot = createSlot<Row>({
    plugin: { pluginId: "test" },
    id: "row",
    contextKey: ({ system, status }) => [system.id, system.updatedAt, status],
  });

  it("ignores a rebuilt record object that carries the same key", () => {
    const prev = { system: { id: "s1", updatedAt: "t1" }, status: "ok" };
    const next = { system: { id: "s1", updatedAt: "t1" }, status: "ok" };
    // Shallow equality would call these different (new `system` object)...
    expect(slotContextEquals(prev, next)).toBe(false);
    // ...the declared key does not.
    expect(slotContextUnchanged({ slot: RowSlot, prev, next })).toBe(true);
  });

  it("re-renders when a key entry changes", () => {
    const prev = { system: { id: "s1", updatedAt: "t1" }, status: "ok" };
    expect(
      slotContextUnchanged({
        slot: RowSlot,
        prev,
        next: { system: { id: "s1", updatedAt: "t2" }, status: "ok" },
      }),
    ).toBe(false);
    expect(
      slotContextUnchanged({
        slot: RowSlot,
        prev,
        next: { system: prev.system, status: "down" },
      }),
    ).toBe(false);
  });

  it("falls back to shallow equality for a slot without a key", () => {
    const Plain = createSlot<{ id: string }>({ plugin: { pluginId: "test" }, id: "plain" });
    expect(
      slotContextUnchanged({ slot: Plain, prev: { id: "a" }, next: { id: "a" } }),
    ).toBe(true);
    expect(
      slotContextUnchanged({ slot: Plain, prev: { id: "a" }, next: { id: "b" } }),
    ).toBe(false);
  });
});

describe("unstable context detection (development warning)", () => {
  afterEach(() => resetUnstableContextWarnings());

  it("flags a rebuilt but deeply equal array or object", () => {
    expect(
      findUnstableContextKeys({
        prev: { ids: ["a", "b"], row: { id: "a" }, name: "x" },
        next: { ids: ["a", "b"], row: { id: "a" }, name: "x" },
      }),
    ).toEqual(["ids", "row"]);
  });

  it("does not flag stable references, changed content, primitives or functions", () => {
    const ids = ["a"];
    expect(
      findUnstableContextKeys({
        prev: { ids, n: 1, run: () => {} },
        next: { ids, n: 1, run: () => {} },
      }),
    ).toEqual([]);
    expect(
      findUnstableContextKeys({ prev: { ids: ["a"] }, next: { ids: ["b"] } }),
    ).toEqual([]);
    expect(findUnstableContextKeys({ prev: undefined, next: { a: [1] } })).toEqual([]);
  });

  it("warns once per slot, and never for a slot with a contextKey", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const Slot = createSlot<{ ids: string[] }>({ plugin: { pluginId: "test" }, id: "unstable" });
    const Keyed = createSlot<{ ids: string[] }>({
      plugin: { pluginId: "test" },
      id: "unstable-keyed",
      contextKey: ({ ids }) => [ids.length],
    });
    for (let render = 0; render < 3; render += 1) {
      warnOnUnstableSlotContext({ slot: Slot, prev: { ids: ["a"] }, next: { ids: ["a"] } });
      warnOnUnstableSlotContext({ slot: Keyed, prev: { ids: ["a"] }, next: { ids: ["a"] } });
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("test.unstable");
    warn.mockRestore();
  });
});
