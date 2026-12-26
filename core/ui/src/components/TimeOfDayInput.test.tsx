import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { setClockPreference } from "../formatting";
import { TimeOfDayInput } from "./TimeOfDayInput";

afterEach(() => {
  cleanup();
  setClockPreference(undefined);
});

const value = (element: HTMLElement) => (element as HTMLInputElement).value;

/** React in the test DOM reads a text field that has the focus on key up. */
function type({ field, text }: { field: HTMLElement; text: string }) {
  act(() => field.focus());
  fireEvent.input(field, { target: { value: text } });
  fireEvent.keyUp(field);
}

describe("TimeOfDayInput", () => {
  it("shows a stored time on the viewer's 12-hour clock", () => {
    setClockPreference("12h");
    const view = render(<TimeOfDayInput value="22:05" onValueChange={() => {}} />);
    expect(value(view.getByLabelText("Hour"))).toBe("10");
    expect(value(view.getByLabelText("Minute"))).toBe("05");
    expect(view.getByRole("button").textContent).toBe("PM");
  });

  it("shows the same time without a switch on a 24-hour clock", () => {
    setClockPreference("24h");
    const view = render(<TimeOfDayInput value="22:05" onValueChange={() => {}} />);
    expect(value(view.getByLabelText("Hour"))).toBe("22");
    expect(view.queryByRole("button")).toBeNull();
  });

  it("stores 24 hours, whatever clock it is typed on", () => {
    setClockPreference("12h");
    const onValueChange = mock((_: string | null) => {});
    const view = render(<TimeOfDayInput value="09:30" onValueChange={onValueChange} />);
    fireEvent.click(view.getByRole("button"));
    expect(onValueChange).toHaveBeenLastCalledWith("21:30");
    type({ field: view.getByLabelText("Hour"), text: "12" });
    expect(onValueChange).toHaveBeenLastCalledWith("12:30");
    type({ field: view.getByLabelText("Hour"), text: "" });
    expect(onValueChange).toHaveBeenLastCalledWith(null);
    // The side is kept while the hour is empty.
    type({ field: view.getByLabelText("Hour"), text: "8" });
    expect(onValueChange).toHaveBeenLastCalledWith("20:30");
  });

  it("lets a side be picked before an hour is typed", () => {
    setClockPreference("12h");
    const onValueChange = mock((_: string | null) => {});
    const view = render(<TimeOfDayInput value={null} onValueChange={onValueChange} />);
    fireEvent.click(view.getByRole("button"));
    type({ field: view.getByLabelText("Hour"), text: "7" });
    type({ field: view.getByLabelText("Minute"), text: "15" });
    expect(onValueChange).toHaveBeenLastCalledWith("19:15");
  });
});
