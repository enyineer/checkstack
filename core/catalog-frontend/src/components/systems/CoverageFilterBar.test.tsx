import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { CoverageFilterBar } from "./CoverageFilterBar";

describe("CoverageFilterBar", () => {
  it("shows the chip with the match count and what to do about the gap", () => {
    const { getByText } = render(
      <CoverageFilterBar gapId="catalog.no-owner" matchCount={2} onRemove={() => {}} />,
    );
    expect(getByText(/Without owning team \(2\)/)).toBeTruthy();
    expect(getByText(/Assign an owning team on the system's Access tab/)).toBeTruthy();
  });

  it("omits the count while the list is loading", () => {
    const { container } = render(<CoverageFilterBar gapId="healthcheck.no-checks" onRemove={() => {}} />);
    expect(container.textContent).toContain("Without checks");
    expect(container.textContent).not.toContain("(");
  });

  it("removes the filter from the chip's x button", () => {
    const onRemove = mock(() => {});
    const { getByLabelText } = render(
      <CoverageFilterBar gapId="notification.no-alert-route" matchCount={1} onRemove={onRemove} />,
    );
    fireEvent.click(getByLabelText("Remove filter: Without alert route"));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
