import "@checkstack/test-dom-setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { staticRead } from "@checkstack/frontend-api";
import {
  QueryBoundary,
  isEmptyQueryData,
  resolveQueryBoundaryState,
} from "./QueryBoundary";

describe("resolveQueryBoundaryState", () => {
  const always = () => true;
  it("loading wins over everything", () => {
    expect(
      resolveQueryBoundaryState({
        query: staticRead<string[]>({ state: "ready", data: [] }),
        queries: [staticRead({ state: "loading" })],
        isEmpty: always,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "loading" });
  });

  it("a failed read is an error, never the empty state", () => {
    const error = new Error("boom");
    expect(
      resolveQueryBoundaryState({
        query: staticRead<string[]>({ state: "error", error }),
        isEmpty: always,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "error", error });
  });

  it("a denied read is denied, never the empty state", () => {
    expect(
      resolveQueryBoundaryState({
        query: staticRead<string[]>({ state: "denied" }),
        isEmpty: always,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "denied" });
  });

  it("only checks emptiness when asked, and carries the scope", () => {
    expect(
      resolveQueryBoundaryState({
        query: staticRead<string[]>({ state: "ready", data: [] }),
        isEmpty: isEmptyQueryData,
        checkEmpty: false,
      }),
    ).toEqual({ kind: "data", data: [] });
    expect(
      resolveQueryBoundaryState({
        query: staticRead<string[]>({ state: "ready", data: [], scope: "visible" }),
        isEmpty: isEmptyQueryData,
        checkEmpty: true,
      }),
    ).toEqual({ kind: "empty", scope: "visible" });
  });
});

describe("QueryBoundary kind", () => {
  it("brings the loading frame, and a node of your own wins", () => {
    for (const kind of ["table", "cards", "detail", "form"] as const) {
      const view = render(
        <QueryBoundary query={staticRead<string[]>({ state: "loading" })} kind={kind}>
          {() => <p>body</p>}
        </QueryBoundary>,
      );
      expect(view.getByRole("status", { name: "Loading" }).getAttribute("aria-busy")).toBe("true");
      view.unmount();
    }
    const own = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "loading" })}
        kind="table"
        loading={<p>mine</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(own.getByText("mine")).toBeDefined();
    expect(own.queryByRole("status")).toBeNull();
  });

  it("empty, failed and not allowed never look alike", () => {
    const text = (query: ReturnType<typeof staticRead<string[]>>) => {
      const view = render(
        <QueryBoundary query={query} resource="checks" empty={{}}>
          {() => <p>body</p>}
        </QueryBoundary>,
      );
      const content = view.container.textContent;
      view.unmount();
      return content;
    };
    const refused = Object.assign(new Error("Forbidden"), { status: 403 });
    const texts = [
      text(staticRead<string[]>({ state: "ready", data: [] })),
      text(staticRead<string[]>({ state: "error", error: new Error("x") })),
      text(staticRead<string[]>({ state: "error", error: refused })),
      text(staticRead<string[]>({ state: "denied" })),
    ];
    expect(new Set(texts).size).toBe(4);
    expect(texts[2]).toContain("You do not have access to the checks.");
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
        query={staticRead<string[]>({ state: "loading" })}
        resource="checks"
        loading={<p>Loading checks</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Loading checks")).toBeDefined();
  });

  it("renders nothing for a denied read (or the denied node)", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "denied" })}
        resource="checks"
        empty={{}}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.queryByText("No checks yet")).toBeNull();
    expect(view.container.textContent).toBe("");
    const custom = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "denied" })}
        denied={<p>Ask an admin</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(custom.getByText("Ask an admin")).toBeDefined();
  });

  it("renders the error state with a working retry, never the empty state", () => {
    const refetch = mock(() => Promise.resolve(undefined));
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>(
          { state: "error", error: new Error("backend down") },
          { refetch },
        )}
        resource="checks"
        empty={{}}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Could not load the checks.")).toBeDefined();
    expect(view.queryByText("backend down")).toBeNull();
    expect(view.queryByText("No checks yet")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("uses the generic error headline without a resource", () => {
    const view = render(
      <QueryBoundary query={staticRead<string[]>({ state: "error", error: new Error("x") })}>
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Could not load this.")).toBeDefined();
  });

  it("renders the default empty state for an empty array", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "ready", data: [] })}
        resource="checks"
        empty={{ description: "Create one to start." }}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("No checks yet")).toBeDefined();
    expect(view.getByText("Create one to start.")).toBeDefined();
  });

  it("words a filtered empty result as nothing you can see", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "ready", data: [], scope: "visible" })}
        resource="incidents"
        empty={{}}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("No incidents you can see")).toBeDefined();
    const fn = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "ready", data: [], scope: "visible" })}
        empty={({ scope }) => <p>{scope}</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(fn.getByText("visible")).toBeDefined();
  });

  it("renders a custom empty node and honors isEmpty", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<{ items: string[] }>({ state: "ready", data: { items: [] } })}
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
        query={staticRead<string[]>({ state: "ready", data: ["a", "b"] })}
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
  it("is loading while any of several reads loads", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "ready", data: ["a"] })}
        queries={[staticRead<number>({ state: "loading" })]}
        loading={<p>Loading both</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Loading both")).toBeDefined();
  });

  it("an error in any read shows the error and retry refetches only the failed", () => {
    const okRefetch = mock(() => Promise.resolve(undefined));
    const failedRefetch = mock(() => Promise.resolve(undefined));
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "ready", data: ["a"] }, { refetch: okRefetch })}
        queries={[
          staticRead<number>(
            { state: "error", error: new Error("second failed") },
            { refetch: failedRefetch },
          ),
        ]}
        resource="things"
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Could not load the things.")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(failedRefetch).toHaveBeenCalledTimes(1);
    expect(okRefetch).toHaveBeenCalledTimes(0);
  });

  it("a disabled (idle) read renders the idle state, not a skeleton", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "idle" })}
        loading={<p>skeleton</p>}
        idle={<p>Pick a run</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Pick a run")).toBeDefined();
    expect(view.queryByText("skeleton")).toBeNull();
  });

  it("an idle read falls back to the empty state", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<string[]>({ state: "idle" })}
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
        query={staticRead<{ record?: string }>({ state: "ready", data: {} })}
        isMissing={(data) => !data.record}
        missing={<p>Not found</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("Not found")).toBeDefined();
    const fallback = render(
      <QueryBoundary
        query={staticRead<{ record?: string }>({ state: "ready", data: {} })}
        isMissing={(data) => !data.record}
        resource="runs"
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(fallback.getByText("Could not load the runs.")).toBeDefined();
  });

  it("a disabled read with isMissing renders the missing state", () => {
    const view = render(
      <QueryBoundary
        query={staticRead<{ id: string }>({ state: "idle" })}
        isMissing={(record) => !record}
        missing={<p>No record</p>}
      >
        {() => <p>body</p>}
      </QueryBoundary>,
    );
    expect(view.getByText("No record")).toBeDefined();
  });
});

describe("QueryBoundary with data kept after a failed refresh", () => {
  it("says so above the content, keeps the content mounted and offers to try again", () => {
    const refetch = mock(async () => {});
    const boundary = (refreshError?: Error) => (
      <QueryBoundary
        query={staticRead({ state: "ready", data: ["a"], refreshError }, { refetch })}
        resource="this stream"
      >
        {() => <input aria-label="Name" />}
      </QueryBoundary>
    );
    const view = render(boundary());
    expect(view.queryByRole("alert")).toBeNull();
    const field = view.getByLabelText("Name");
    view.rerender(boundary(new Error("boom")));
    expect(view.getByText("Could not refresh this stream.")).toBeTruthy();
    expect(view.getByLabelText("Name")).toBe(field);
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
