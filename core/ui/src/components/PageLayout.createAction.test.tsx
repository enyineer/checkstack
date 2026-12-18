import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { EmptyState } from "./EmptyState";
import { ListEmptyState } from "./ListEmptyState";
import { PageLayout } from "./PageLayout";

afterEach(() => cleanup());

const page = ({ empty }: { empty?: React.ReactNode }) => (
  <MemoryRouter>
    <PageLayout
      title="Incidents"
      actions={<button type="button">Follow</button>}
      createAction={<button type="button">Report incident</button>}
    >
      {empty ?? <p>a row</p>}
    </PageLayout>
  </MemoryRouter>
);

describe("PageLayout createAction", () => {
  it("shows the header create action next to the other actions when the list has rows", () => {
    const view = render(page({}));
    expect(view.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Follow",
      "Report incident",
    ]);
  });

  it("hides ONLY the create action while an owning empty state carries it", () => {
    const view = render(
      page({
        empty: (
          <ListEmptyState
            resource="incidents"
            ownsCreateAction
            actions={<button type="button">Report incident</button>}
          />
        ),
      }),
    );
    const names = view.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Follow", "Report incident"]);
    expect(view.getAllByText("Report incident")).toHaveLength(1);
    expect(
      view.container.querySelector("header, [data-page-header]")?.textContent ??
        "",
    ).not.toContain("Report incident");
  });

  it("brings the header action back when the empty state goes away", () => {
    const view = render(
      page({
        empty: (
          <EmptyState
            title="None"
            ownsCreateAction
            actions={<button type="button">Report incident</button>}
          />
        ),
      }),
    );
    expect(view.getAllByText("Report incident")).toHaveLength(1);
    view.rerender(page({}));
    expect(view.getAllByText("Report incident")).toHaveLength(1);
    expect(view.getByText("a row")).toBeTruthy();
  });

  it("keeps the header action for an empty state that does not own it", () => {
    const view = render(
      page({
        empty: (
          <EmptyState
            title="None"
            actions={<button type="button">Clear filters</button>}
          />
        ),
      }),
    );
    expect(view.getByText("Report incident")).toBeTruthy();
    expect(view.getByText("Clear filters")).toBeTruthy();
  });
});
