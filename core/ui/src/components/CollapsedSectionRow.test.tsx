import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { CollapsedSectionRow } from "./CollapsedSectionRow";

afterEach(() => cleanup());

describe("CollapsedSectionRow", () => {
  it("shows the title and summary and expands on click", () => {
    const onExpand = mock(() => {});
    const view = render(
      <CollapsedSectionRow title="Reliability" summary="1 SLO at risk" onExpand={onExpand} />,
    );
    const button = view.getByRole("button", { name: /^Expand Reliability/ });
    expect(button.textContent).toContain("Reliability");
    expect(button.textContent).toContain("1 SLO at risk");
    fireEvent.click(button);
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("renders no summary when none is given", () => {
    const view = render(<CollapsedSectionRow title="Announcements" onExpand={() => {}} />);
    expect(view.getByRole("button").textContent).toBe("Expand Announcements");
  });
});
