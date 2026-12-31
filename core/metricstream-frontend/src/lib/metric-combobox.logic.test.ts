import { describe, expect, it } from "bun:test";
import { comboboxInputValue, serverQuery } from "./metric-combobox.logic";

describe("comboboxInputValue", () => {
  it("shows the chosen metric while closed", () => {
    expect(comboboxInputValue({ open: false, query: "", chosen: "cpu" })).toBe("cpu");
  });
  it("shows nothing for no choice while closed", () => {
    expect(comboboxInputValue({ open: false, query: "", chosen: undefined })).toBe("");
  });
  it("shows the typed text while open", () => {
    expect(comboboxInputValue({ open: true, query: "me", chosen: "cpu" })).toBe("me");
  });
});

describe("serverQuery", () => {
  it("lists everything for blank text", () => {
    expect(serverQuery({ typed: "  " })).toBeUndefined();
  });
  it("trims typed text", () => {
    expect(serverQuery({ typed: " cpu " })).toBe("cpu");
  });
});
