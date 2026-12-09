import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { render } from "@testing-library/react";
import { TourErrorBoundary, guardTour } from "./TourErrorBoundary";

function Broken(): React.ReactElement {
  throw new Error("metadata.contribution.steps is not iterable");
}

describe("the tour can never take the app down", () => {
  let errors: ReturnType<typeof spyOn<Console, "error">>;
  beforeEach(() => {
    errors = spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => errors.mockRestore());

  it("a throwing tour surface renders nothing and the rest of the app stays", () => {
    const Guarded = guardTour<unknown>({ Component: Broken, label: "controller" });
    const view = render(
      <main>
        <Guarded />
        <p>the page</p>
      </main>,
    );
    expect(view.getByText("the page")).not.toBeNull();
    expect(
      errors.mock.calls.some((call: unknown[]) =>
        String(call[0]).includes("[tour] controller failed and was hidden"),
      ),
    ).toBe(true);
  });

  it("a failing help-menu section leaves the other menu items", () => {
    const view = render(
      <ul>
        <TourErrorBoundary label="help menu">
          <Broken />
        </TourErrorBoundary>
        <li>Documentation</li>
      </ul>,
    );
    expect(view.getByText("Documentation")).not.toBeNull();
  });

  it("renders its children when nothing fails", () => {
    const view = render(
      <TourErrorBoundary label="x">
        <p>fine</p>
      </TourErrorBoundary>,
    );
    expect(view.getByText("fine")).not.toBeNull();
  });
});
