import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { NoResultsState } from "./NoResultsState";

afterEach(() => cleanup());

describe("NoResultsState", () => {
  it("says what does not match, never that there is none yet", () => {
    const onClear = mock(() => {});
    const view = render(<NoResultsState resource="on-call schedules" onClear={onClear} />);
    expect(view.getByText("No on-call schedules match")).toBeDefined();
    expect(view.container.textContent).not.toContain("yet");
    fireEvent.click(view.getByRole("button", { name: "Clear filters" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("has no button when there is nothing to clear", () => {
    expect(render(<NoResultsState resource="runs" />).queryByRole("button")).toBeNull();
  });
});
