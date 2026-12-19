import { describe, expect, it } from "bun:test";
import { nextRadioIndex, tabStopIndex } from "./connector-type-picker.logic";

const none = [false, false, false, false];

describe("nextRadioIndex", () => {
  it("steps with the arrows and wraps at both ends", () => {
    expect(nextRadioIndex({ key: "ArrowRight", current: 0, disabled: none })).toBe(1);
    expect(nextRadioIndex({ key: "ArrowDown", current: 3, disabled: none })).toBe(0);
    expect(nextRadioIndex({ key: "ArrowLeft", current: 0, disabled: none })).toBe(3);
    expect(nextRadioIndex({ key: "ArrowUp", current: 2, disabled: none })).toBe(1);
  });

  it("skips disabled options", () => {
    const disabled = [false, true, true, false];
    expect(nextRadioIndex({ key: "ArrowRight", current: 0, disabled })).toBe(3);
    expect(nextRadioIndex({ key: "ArrowLeft", current: 3, disabled })).toBe(0);
  });

  it("jumps with Home and End to the first and last pickable option", () => {
    const disabled = [true, false, false, true];
    expect(nextRadioIndex({ key: "Home", current: 2, disabled })).toBe(1);
    expect(nextRadioIndex({ key: "End", current: 1, disabled })).toBe(2);
  });

  it("ignores other keys and a group with nothing to pick", () => {
    expect(nextRadioIndex({ key: "a", current: 0, disabled: none })).toBeUndefined();
    expect(nextRadioIndex({ key: "ArrowRight", current: 0, disabled: [] })).toBeUndefined();
    expect(nextRadioIndex({ key: "ArrowRight", current: 0, disabled: [true, true] })).toBeUndefined();
    expect(nextRadioIndex({ key: "Home", current: 0, disabled: [true] })).toBeUndefined();
  });
});

describe("tabStopIndex", () => {
  it("is the selected option, else the first pickable one", () => {
    expect(tabStopIndex({ selected: 2, disabled: none })).toBe(2);
    expect(tabStopIndex({ selected: -1, disabled: none })).toBe(0);
    expect(tabStopIndex({ selected: -1, disabled: [true, false] })).toBe(1);
    expect(tabStopIndex({ selected: 0, disabled: [true, false] })).toBe(1);
  });
});
