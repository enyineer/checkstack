import { describe, expect, it } from "bun:test";
import { computePagerState, offsetAfterEmptyPage } from "./listPager.logic";

describe("computePagerState", () => {
  it("hides the pager when everything fits on one page", () => {
    expect(
      computePagerState({ offset: 0, shown: 50, total: 50, pageSize: 50 })
        .visible,
    ).toBe(false);
  });

  it("pages through a list larger than 100 entries using total", () => {
    const first = computePagerState({
      offset: 0,
      shown: 50,
      total: 130,
      pageSize: 50,
    });
    expect(first).toMatchObject({
      visible: true,
      label: "1-50 of 130",
      canPrevious: false,
      canNext: true,
      nextOffset: 50,
    });
    const last = computePagerState({
      offset: 100,
      shown: 30,
      total: 130,
      pageSize: 50,
    });
    expect(last).toMatchObject({
      label: "101-130 of 130",
      canPrevious: true,
      canNext: false,
      previousOffset: 50,
    });
  });
});

describe("offsetAfterEmptyPage", () => {
  it("steps back when the last page empties but entries remain", () => {
    expect(
      offsetAfterEmptyPage({ offset: 100, shown: 0, total: 100, pageSize: 50 }),
    ).toBe(50);
  });

  it("does nothing otherwise", () => {
    expect(
      offsetAfterEmptyPage({ offset: 0, shown: 0, total: 0, pageSize: 50 }),
    ).toBeUndefined();
    expect(
      offsetAfterEmptyPage({ offset: 50, shown: 3, total: 53, pageSize: 50 }),
    ).toBeUndefined();
  });
});
