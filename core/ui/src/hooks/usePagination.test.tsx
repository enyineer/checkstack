import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { usePagination, usePaginationSync } from "./usePagination";

/** A list of `total` rows (undefined while it loads), opened on `page`. */
const paged = ({ page, total }: { page: number; total: number | undefined }) =>
  renderHook(
    ({ total }: { total: number | undefined }) => {
      const pagination = usePagination({ defaultPage: page, defaultLimit: 25 });
      usePaginationSync(pagination, total);
      return pagination;
    },
    { initialProps: { total } },
  );

describe("usePagination", () => {
  it("goes to the last page when the list gets shorter than the page", () => {
    const { result, rerender } = paged({ page: 4, total: 100 });
    expect(result.current.page).toBe(4);
    rerender({ total: 30 });
    expect(result.current).toMatchObject({ page: 2, totalPages: 2, offset: 25 });
    rerender({ total: 0 });
    expect(result.current).toMatchObject({ page: 1, totalPages: 1, offset: 0 });
  });

  it("keeps the page of a link until the total is known", () => {
    const { result, rerender } = paged({ page: 4, total: undefined });
    expect(result.current.page).toBe(4);
    rerender({ total: 100 });
    expect(result.current.page).toBe(4);
  });

  it("starts at the first page when the page size changes", () => {
    const { result } = paged({ page: 3, total: 100 });
    act(() => result.current.setLimit(50));
    expect(result.current).toMatchObject({ page: 1, totalPages: 2 });
  });
});
