import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Pagination, pageSizeOptions } from "./Pagination";

afterEach(() => cleanup());

describe("Pagination", () => {
  it("offers the current page size even when it is not a standard one", () => {
    expect(pageSizeOptions({ pageSizes: [10, 25, 50], limit: 20 })).toEqual([10, 20, 25, 50]);
    expect(pageSizeOptions({ pageSizes: [10, 25, 50], limit: 25 })).toEqual([10, 25, 50]);
  });

  it("shows the current page size and what is counted", () => {
    const view = render(
      <Pagination
        page={1}
        totalPages={3}
        onPageChange={() => {}}
        limit={20}
        onPageSizeChange={() => {}}
        total={1}
        noun={{ singular: "incident", plural: "incidents" }}
        showPageSize
        showTotal
      />,
    );
    expect(view.getByRole("combobox", { name: "Rows per page" }).textContent).toContain("20");
    expect(view.getByText("1 incident")).toBeDefined();
  });

  it("groups a large total", () => {
    const view = render(
      <Pagination
        page={1}
        totalPages={359}
        onPageChange={() => {}}
        total={8959}
        noun={{ singular: "run", plural: "runs" }}
        showTotal
      />,
    );
    expect(view.getByText("8,959 runs")).toBeDefined();
  });
});
