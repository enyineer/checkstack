import { describe, expect, it } from "bun:test";
import {
  findStickyBlocker,
  horizontalScrollState,
  sameScrollState,
} from "./table-scroll.logic";

describe("horizontalScrollState", () => {
  it("reports no overflow for content that fits (sub-pixel slack ignored)", () => {
    expect(
      horizontalScrollState({ scrollLeft: 0, scrollWidth: 800.5, clientWidth: 800 }),
    ).toEqual({ overflowing: false, moreLeft: false, moreRight: false });
  });

  it("shows more to the right at the start, both sides mid-way, left at the end", () => {
    const base = { scrollWidth: 1200, clientWidth: 800 };
    expect(horizontalScrollState({ ...base, scrollLeft: 0 })).toEqual({
      overflowing: true,
      moreLeft: false,
      moreRight: true,
    });
    expect(horizontalScrollState({ ...base, scrollLeft: 200 })).toEqual({
      overflowing: true,
      moreLeft: true,
      moreRight: true,
    });
    expect(horizontalScrollState({ ...base, scrollLeft: 400 })).toEqual({
      overflowing: true,
      moreLeft: true,
      moreRight: false,
    });
  });

  it("compares states by value", () => {
    const a = horizontalScrollState({ scrollLeft: 0, scrollWidth: 900, clientWidth: 800 });
    expect(sameScrollState(a, { ...a })).toBe(true);
    expect(sameScrollState(a, { ...a, moreLeft: true })).toBe(false);
  });
});

describe("findStickyBlocker", () => {
  const visible = { overflowX: "visible", overflowY: "visible", scrollsVertically: false };
  const page = { overflowX: "hidden", overflowY: "auto", scrollsVertically: true };

  it("finds an overflow-hidden card below the page scroller", () => {
    expect(
      findStickyBlocker({
        ancestors: [visible, { overflowX: "hidden", overflowY: "hidden", scrollsVertically: false }, page],
      }),
    ).toBe(1);
  });

  it("finds an old overflow-x-auto wrapper that does not scroll vertically", () => {
    expect(
      findStickyBlocker({
        ancestors: [{ overflowX: "auto", overflowY: "auto", scrollsVertically: false }, page],
      }),
    ).toBe(0);
  });

  it("accepts overflow-clip wrappers and stops at the page scroller", () => {
    expect(
      findStickyBlocker({
        ancestors: [{ overflowX: "clip", overflowY: "clip", scrollsVertically: false }, page, { overflowX: "hidden", overflowY: "hidden", scrollsVertically: false }],
      }),
    ).toBe(-1);
  });
});
