import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import {
  QueryBoundary,
  isEmptyQueryData,
  resolveQueryBoundaryState,
  type QueryBoundaryQuery,
} from "./QueryBoundary";

const query = <T,>(
  overrides: Partial<QueryBoundaryQuery<T>>,
): QueryBoundaryQuery<T> => ({
  data: undefined,
  isLoading: false,
  isError: false,
  error: undefined,
  refetch: () => {},
  ...overrides,
});

describe("resolveQueryBoundaryState", () => {
  const always = () => false;
  it("loading wins over everything", () => {
    expect(
      resolveQueryBoundaryState({
        query: query<string[]>({ isLoading: true, isError: true, data: [] }),
        isEmpty: always,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "loading" });
  });

  it("an error beats the data", () => {
    const error = new Error("boom");
    expect(
      resolveQueryBoundaryState({
        query: query<string[]>({ isError: true, error, data: ["a"] }),
        isEmpty: always,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "error", error });
  });

  it("treats data-less settled queries (disabled) as pending", () => {
    expect(
      resolveQueryBoundaryState({
        query: query<string[]>({}),
        isEmpty: always,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "loading" });
  });

  it("only checks emptiness when asked", () => {
    expect(
      resolveQueryBoundaryState({
        query: query<string[]>({ data: [] }),
        isEmpty: isEmptyQueryData,
        checkEmpty: false,
      }),
    ).toEqual({ kind: "data", data: [] });
    expect(
      resolveQueryBoundaryState({
        query: query<string[]>({ data: [] }),
        isEmpty: isEmptyQueryData,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "empty" });
  });
});

describe("isEmptyQueryData", () => {
  it("is empty for an empty array only", () => {
    expect(isEmptyQueryData([])).toBe(true);
    expect(isEmptyQueryData([1])).toBe(false);
    expect(isEmptyQueryData({ items: [] })).toBe(false);
  });
});

describe("QueryBoundary", () => {
  it("renders the loading node", () => {
    const view = render(
      <QueryBoundary
        query={query<string[]>({ isLoading: true })}
        resource="checks"
        loading={<p>Loading checks</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Loading checks")).toBeDefined();
  });

  it("renders the error state with a working retry", () => {
    const refetch = mock(() => {});
    const view = render(
      <QueryBoundary
        query={query<string[]>({
          isError: true,
          error: new Error("backend down"),
          refetch,
        })}
        resource="checks"
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Could not load checks")).toBeDefined();
    expect(view.getByText("backend down")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("uses the generic error headline without a resource", () => {
    const view = render(
      <QueryBoundary
        query={query<string[]>({ isError: true, error: new Error("x") })}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Something went wrong")).toBeDefined();
  });

  it("renders the default empty state for an empty array", () => {
    const view = render(
      <QueryBoundary
        query={query<string[]>({ data: [] })}
        resource="checks"
        empty={{ description: "Create one to start." }}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("No checks yet")).toBeDefined();
    expect(view.getByText("Create one to start.")).toBeDefined();
  });

  it("renders a custom empty node and honours isEmpty", () => {
    const view = render(
      <QueryBoundary
        query={query<{ items: string[] }>({ data: { items: [] } })}
        resource="checks"
        empty={<p>Nothing here</p>}
        isEmpty={(data) => data.items.length === 0}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Nothing here")).toBeDefined();
  });

  it("renders the body with the loaded data", () => {
    const view = render(
      <QueryBoundary
        query={query<string[]>({ data: ["a", "b"] })}
        resource="checks"
        empty={{}}
      >
        {(data) => <p>{data.join(",")}</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("a,b")).toBeDefined();
  });
});

describe("QueryBoundary: combined, idle and missing", () => {
  it("is loading while any of several queries loads", () => {
    const view = render(
      <QueryBoundary
        query={query<string[]>({ data: ["a"] })}
        queries={[query<number>({ isLoading: true })]}
        loading={<p>Loading both</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Loading both")).toBeDefined();
  });

  it("an error in any query shows the error and retry refetches only the failed", () => {
    const okRefetch = mock(() => {});
    const failedRefetch = mock(() => {});
    const view = render(
      <QueryBoundary
        query={query<string[]>({ data: ["a"], refetch: okRefetch })}
        queries={[
          query<number>({
            isError: true,
            error: new Error("second failed"),
            refetch: failedRefetch,
          }),
        ]}
        resource="things"
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("second failed")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(failedRefetch).toHaveBeenCalledTimes(1);
    expect(okRefetch).toHaveBeenCalledTimes(0);
  });

  it("a disabled (idle) query renders the idle state, not a skeleton", () => {
    expect(
      resolveQueryBoundaryState({
        query: query<string[]>({ fetchStatus: "idle" }),
        isEmpty: () => false,
        checkEmpty: false,
      }),
    ).toEqual({ kind: "idle" });
    const view = render(
      <QueryBoundary
        query={query<string[]>({ fetchStatus: "idle" })}
        loading={<p>skeleton</p>}
        idle={<p>Pick a run</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Pick a run")).toBeDefined();
    expect(view.queryByText("skeleton")).toBeNull();
  });

  it("an idle query falls back to the empty state", () => {
    const view = render(
      <QueryBoundary
        query={query<string[]>({ fetchStatus: "idle" })}
        empty={<p>Nothing selected</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Nothing selected")).toBeDefined();
  });

  it("isMissing renders the missing node, else the error state", () => {
    const view = render(
      <QueryBoundary
        query={query<{ record?: string }>({ data: {} })}
        isMissing={(data) => !data.record}
        missing={<p>Not found</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Not found")).toBeDefined();
    const fallback = render(
      <QueryBoundary
        query={query<{ record?: string }>({ data: {} })}
        isMissing={(data) => !data.record}
        resource="runs"
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(fallback.getByText("Could not load runs")).toBeDefined();
  });

  it("a disabled query with isMissing renders the missing state", () => {
    const view = render(
      <QueryBoundary
        query={query<{ id: string }>({ fetchStatus: "idle" })}
        isMissing={(record) => !record}
        missing={<p>No record</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("No record")).toBeDefined();
  });
});
