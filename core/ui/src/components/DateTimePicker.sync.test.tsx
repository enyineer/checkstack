import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { DateTimePicker } from "./DateTimePicker";

afterEach(cleanup);

type View = ReturnType<typeof render>;
const input = (view: View, name: string) => view.getByLabelText(name) as HTMLInputElement;
const date = (view: View) =>
  ["Day", "Month", "Year"].map((name) => input(view, name).value).join(".");

function type(view: View, name: string, text: string): void {
  const field = input(view, name);
  act(() => {
    field.focus();
    fireEvent.focusIn(field);
    fireEvent.change(field, { target: { value: text } });
    fireEvent.keyUp(field);
  });
}

const PRESET = new Date(2030, 2, 15);

/** A parent with a "clear" and a "preset" button, as forms have them. */
function Parent({
  initial,
  seen,
  accept = () => true,
}: {
  initial: Date | null;
  seen: Array<Date | null>;
  accept?: (date: Date | null) => boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DateTimePicker
        dateOnly
        value={value}
        onValueChange={(next) => {
          seen.push(next);
          if (accept(next)) setValue(next);
        }}
      />
      <button type="button" onClick={() => setValue(null)}>
        clear
      </button>
      <button type="button" onClick={() => setValue(PRESET)}>
        preset
      </button>
      <button type="button">elsewhere</button>
    </>
  );
}

const press = (view: View, name: string) =>
  act(() => {
    fireEvent.click(view.getByText(name));
  });
const leave = (view: View) =>
  act(() => {
    view.getByText("elsewhere").focus();
    fireEvent.focusOut(input(view, "Year"), {
      relatedTarget: view.getByText("elsewhere"),
    });
  });

describe("DateTimePicker and its value", () => {
  it("makes no date from a year still being typed", () => {
    const seen: Array<Date | null> = [];
    const view = render(<Parent initial={null} seen={seen} />);
    type(view, "Day", "4");
    type(view, "Month", "7");
    for (const year of ["2", "20", "202"]) type(view, "Year", year);
    expect(seen.every((value) => value === null)).toBe(true);
    type(view, "Year", "2026");
    expect(seen.at(-1)).toEqual(new Date(2026, 6, 4));
    expect(date(view)).toBe("4.7.2026");
  });

  it("flags an incomplete year once the field is left, and keeps it as typed", () => {
    const view = render(<Parent initial={null} seen={[]} />);
    type(view, "Year", "26");
    expect(view.queryByRole("alert")).toBeNull();
    act(() => {
      fireEvent.focusOut(input(view, "Year"));
    });
    expect(input(view, "Year").value).toBe("26");
    expect(view.getByRole("alert").textContent).toContain("four digits");
  });

  it("goes blank when the value is cleared from outside", () => {
    const view = render(<Parent initial={new Date(2026, 6, 4)} seen={[]} />);
    press(view, "clear");
    expect(date(view)).toBe("..");
  });

  it("shows a preset chosen after partial typing", () => {
    const view = render(<Parent initial={null} seen={[]} />);
    type(view, "Day", "4");
    press(view, "preset");
    expect(date(view)).toBe("15.03.2030");
  });

  it("returns to the parent's value after it rejected a typed one", () => {
    const view = render(
      <Parent initial={new Date(2026, 6, 4)} seen={[]} accept={() => false} />,
    );
    type(view, "Year", "2020");
    leave(view);
    expect(date(view)).toBe("04.07.2026");
  });

  it("flags a typed date outside the limits", () => {
    const view = render(
      <DateTimePicker
        dateOnly
        value={new Date(2026, 0, 1)}
        minDate={new Date(2026, 5, 1)}
        onValueChange={() => {}}
      />,
    );
    expect(view.getByRole("alert").textContent).toContain("or later");
  });

  it("disables days outside the limits in the calendar", () => {
    const view = render(
      <DateTimePicker
        dateOnly
        value={new Date(2026, 5, 15)}
        minDate={new Date(2026, 5, 10)}
        maxDate={new Date(2026, 5, 20)}
        onValueChange={() => {}}
      />,
    );
    act(() => {
      fireEvent.click(view.getByLabelText("Open calendar"));
    });
    const day = (number: number) =>
      [...document.querySelectorAll<HTMLButtonElement>(".rdp-day_button")].find(
        (button) => button.textContent === String(number),
      );
    expect(day(9)?.disabled).toBe(true);
    expect(day(21)?.disabled).toBe(true);
    expect(day(12)?.disabled).toBe(false);
  });
});
