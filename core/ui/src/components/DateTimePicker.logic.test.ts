import { describe, expect, it } from "bun:test";
import { dateFieldOrder } from "./DateTimePicker.logic";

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
