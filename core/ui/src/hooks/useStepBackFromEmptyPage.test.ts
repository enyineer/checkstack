import { describe, expect, it } from "bun:test";
import { pageBeforeEmptyPage } from "./useStepBackFromEmptyPage";

describe("pageBeforeEmptyPage", () => {
  it("goes to the last page that has items", () => {
    expect(pageBeforeEmptyPage({ page: 5, total: 30, pageSize: 25 })).toBe(2);
    expect(pageBeforeEmptyPage({ page: 2, total: 0, pageSize: 25 })).toBe(1);
  });

  it("steps back one page when the list cannot be counted", () => {
    expect(pageBeforeEmptyPage({ page: 3, total: null, pageSize: 25 })).toBe(2);
  });

  it("never stays on the empty page, whatever the count says", () => {
    expect(pageBeforeEmptyPage({ page: 2, total: 100, pageSize: 25 })).toBe(1);
  });
});
