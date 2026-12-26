import { describe, expect, it } from "bun:test";
import {
  dateFieldOrder,
  from12HourInput,
  to12Hour,
} from "./DateTimePicker.logic";
import { uses12Hour } from "../formatting/clock";

describe("dateFieldOrder", () => {
  it("follows the locale", () => {
    expect(dateFieldOrder({ locale: "en-US" })).toEqual(["month", "day", "year"]);
    expect(dateFieldOrder({ locale: "de-DE" })).toEqual(["day", "month", "year"]);
    expect(dateFieldOrder({ locale: "ja-JP" })).toEqual(["year", "month", "day"]);
  });

  it("always names all three fields", () => {
    expect([...dateFieldOrder()].toSorted()).toEqual(["day", "month", "year"]);
  });
});

describe("12-hour clock", () => {
  it("follows the locale", () => {
    expect(uses12Hour({ locale: "en-US" })).toBe(true);
    expect(uses12Hour({ locale: "de-DE" })).toBe(false);
  });
  it("maps 24h to the clock face", () => {
    expect(to12Hour({ hour24: 0 })).toEqual({ hour12: 12, period: "AM" });
    expect(to12Hour({ hour24: 9 })).toEqual({ hour12: 9, period: "AM" });
    expect(to12Hour({ hour24: 12 })).toEqual({ hour12: 12, period: "PM" });
    expect(to12Hour({ hour24: 21 })).toEqual({ hour12: 9, period: "PM" });
  });
  it("maps typed text back", () => {
    expect(from12HourInput({ text: "12", period: "AM" })).toBe(0);
    expect(from12HourInput({ text: "12", period: "PM" })).toBe(12);
    expect(from12HourInput({ text: "9", period: "PM" })).toBe(21);
    expect(from12HourInput({ text: "9", period: "AM" })).toBe(9);
    expect(from12HourInput({ text: "17", period: "AM" })).toBe(17);
    expect(from12HourInput({ text: "0", period: "AM" })).toBeUndefined();
    expect(from12HourInput({ text: "", period: "AM" })).toBeUndefined();
  });
});
