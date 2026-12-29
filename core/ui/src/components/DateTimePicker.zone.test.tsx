import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { DateTimePicker } from "./DateTimePicker";
import { formatDateTime } from "../formatting/date";
import {
  instantOfZonedParts,
  setTimeZonePreference,
  zonedParts,
} from "../formatting/time-zone";

afterEach(() => {
  cleanup();
  setTimeZonePreference({ preference: "local" });
});

type View = ReturnType<typeof render>;
const field = (view: View, name: string) => (view.getByLabelText(name) as HTMLInputElement).value;
const time = (view: View) => `${field(view, "Day")} ${field(view, "Hour")}:${field(view, "Minute")}`;

/** Typing fires in the test DOM after a focus, as in a browser. */
function type(view: View, name: string, text: string): void {
  const input = view.getByLabelText(name);
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyUp(input);
  });
}

describe("DateTimePicker in the display time zone", () => {
  const value = new Date("2026-07-04T23:10:00Z");

  it("shows the same time as the rest of the page, names the zone and follows a change", () => {
    setTimeZonePreference({ preference: "utc" });
    const view = render(<DateTimePicker value={value} onValueChange={() => {}} />);
    expect(time(view)).toBe("04 11:10");
    expect(formatDateTime(value)).toContain("11:10");
    expect(view.getByTestId("date-time-zone").textContent).toBe("UTC");

    act(() => setTimeZonePreference({ preference: "Asia/Tokyo" }));
    expect(time(view)).toBe("05 8:10");
    expect(view.getByTestId("date-time-zone").textContent).toBe("GMT+9");
  });

  it("reads typed times in that zone", () => {
    const seen: Array<Date | null> = [];
    setTimeZonePreference({ preference: "Asia/Tokyo" });
    const view = render(<DateTimePicker value={value} onValueChange={(next) => seen.push(next)} />);
    type(view, "Hour", "10");
    expect(seen.at(-1)?.toISOString()).toBe("2026-07-05T01:10:00.000Z");
  });

  it("keeps a day a day, whatever the zone", () => {
    setTimeZonePreference({ preference: "Pacific/Kiritimati" });
    const view = render(<DateTimePicker dateOnly value={new Date(2026, 6, 4)} onValueChange={() => {}} />);
    expect(field(view, "Day")).toBe("04");
    expect(view.queryByTestId("date-time-zone")).toBeNull();
  });
});

describe("instantOfZonedParts", () => {
  const zone = "Europe/Berlin";
  const at = (day: string, month: number, hour: number, minute = 30) =>
    new Date(
      instantOfZonedParts({ zone, parts: { year: 2026, month, day: Number(day), hour, minute } }),
    ).toISOString();

  it("follows summer and winter time", () => {
    expect(at("4", 7, 12)).toBe("2026-07-04T10:30:00.000Z");
    expect(at("4", 1, 12)).toBe("2026-01-04T11:30:00.000Z");
  });

  it("moves a skipped time forward and takes the first of a repeated one", () => {
    expect(at("29", 3, 2)).toBe("2026-03-29T01:30:00.000Z");
    expect(at("25", 10, 2)).toBe("2026-10-25T00:30:00.000Z");
  });

  it("is the reverse of zonedParts around the clock changes", () => {
    for (const start of ["2026-03-28T20:00Z", "2026-10-25T02:00Z"]) {
      for (let hour = 0; hour < 12; hour += 1) {
        const t = Date.parse(start.replace("Z", ":00Z")) + hour * 3_600_000;
        expect(instantOfZonedParts({ zone, parts: zonedParts({ t, zone }) })).toBe(t);
      }
    }
  });
});
