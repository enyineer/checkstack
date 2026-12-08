import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { SegmentedControl } from "./SegmentedControl";

const options = [
  { value: "starred", label: "Starred" },
  { value: "teams", label: "My teams" },
  { value: "all", label: "All" },
] as const;

describe("SegmentedControl", () => {
  it("is a named group of toggle buttons with the current one pressed", () => {
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="Scope"
        options={options}
        value="teams"
        onValueChange={() => {}}
      />,
    );
    expect(getByRole("group", { name: "Scope" })).toBeTruthy();
    expect(
      getByRole("button", { name: "My teams" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      getByRole("button", { name: "All" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("reports a new choice but not a click on the current one", () => {
    const onValueChange = mock(() => {});
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="Scope"
        options={options}
        value="teams"
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(getByRole("button", { name: "My teams" }));
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.click(getByRole("button", { name: "All" }));
    expect(onValueChange).toHaveBeenCalledWith("all");
  });
});
