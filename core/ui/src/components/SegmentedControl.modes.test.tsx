import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { SegmentedControl, nextSegmentedSelection, type SegmentedControlOption } from "./SegmentedControl";

afterEach(cleanup);

type Level = "ok" | "warn" | "down";
const options: SegmentedControlOption<Level>[] = [
  { value: "ok", label: "Healthy", count: 4 },
  { value: "warn", label: "Degraded", count: 0 },
  { value: "down", label: "Down" },
];

describe("nextSegmentedSelection", () => {
  it("single mode ignores the current value", () => {
    const props = { options, ariaLabel: "x", value: "ok" as Level, onValueChange: () => {} };
    expect(nextSegmentedSelection({ props, clicked: "ok" })).toBeUndefined();
    expect(nextSegmentedSelection({ props, clicked: "down" })).toEqual({ value: "down" });
  });
  it("allowDeselect toggles the current value off", () => {
    const props = { options, ariaLabel: "x", allowDeselect: true as const, value: "ok" as "ok" | null, onValueChange: () => {} };
    expect(nextSegmentedSelection({ props, clicked: "ok" })).toEqual({ value: null });
    expect(nextSegmentedSelection({ props: { ...props, value: null }, clicked: "down" })).toEqual({ value: "down" });
  });
  it("multiple adds and removes", () => {
    const props = { options, ariaLabel: "x", multiple: true as const, value: ["ok"] as Level[], onValueChange: () => {} };
    expect(nextSegmentedSelection({ props, clicked: "warn" })).toEqual({ value: ["ok", "warn"] });
    expect(nextSegmentedSelection({ props, clicked: "ok" })).toEqual({ value: [] });
  });
});

describe("SegmentedControl modes", () => {
  it("multiple: several segments are pressed and clicks toggle", () => {
    const onValueChange = mock((_value: string[]) => {});
    const { getByRole } = render(
      <SegmentedControl ariaLabel="Severity" options={options} multiple value={["ok", "down"]} onValueChange={onValueChange} />,
    );
    expect(getByRole("button", { name: /Healthy/ }).getAttribute("aria-pressed")).toBe("true");
    expect(getByRole("button", { name: /Degraded/ }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(getByRole("button", { name: /Degraded/ }));
    expect(onValueChange).toHaveBeenLastCalledWith(["ok", "down", "warn"]);
    fireEvent.click(getByRole("button", { name: /Healthy/ }));
    expect(onValueChange).toHaveBeenLastCalledWith(["down"]);
  });

  it("allowDeselect: clicking the selected segment clears it", () => {
    const onValueChange = mock((_value: string | null) => {});
    const { getByRole } = render(
      <SegmentedControl ariaLabel="Filter" options={options} allowDeselect value="ok" onValueChange={onValueChange} />,
    );
    fireEvent.click(getByRole("button", { name: /Healthy/ }));
    expect(onValueChange).toHaveBeenCalledWith(null);
  });

  it("shows counts (including zero) and icons", () => {
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="View"
        options={[{ value: "a", label: "Open", count: 0, icon: <svg data-testid="i" /> }]}
        value="a"
        onValueChange={() => {}}
      />,
    );
    expect(getByRole("radio", { name: /Open/ }).textContent).toBe("Open0");
    expect(getByRole("radio").querySelector("[data-testid=i]")).toBeTruthy();
  });

  it("wrap lays segments out as separate bordered buttons", () => {
    const { getByRole } = render(
      <SegmentedControl ariaLabel="Days" options={options} wrap value="ok" onValueChange={() => {}} />,
    );
    expect(getByRole("radiogroup").className).toContain("flex-wrap");
    expect(getByRole("radio", { name: /Down/ }).className).toContain("rounded");
  });
});
