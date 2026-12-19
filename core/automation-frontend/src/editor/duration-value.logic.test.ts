import { describe, expect, it } from "bun:test";
import { fixedDuration, isTemplateDuration, nextFixedDuration } from "./duration-value.logic";

describe("duration value helpers", () => {
  it("tells a template dwell from a fixed one", () => {
    expect(isTemplateDuration({ template: "{{ x }}" })).toBe(true);
    expect(isTemplateDuration({ minutes: 5 })).toBe(false);
    expect(isTemplateDuration(undefined)).toBe(false);
  });

  it("hands only a fixed dwell to the duration input", () => {
    expect(fixedDuration({ minutes: 5 })).toEqual({ minutes: 5 });
    expect(fixedDuration({ template: "{{ x }}" })).toBeUndefined();
    expect(fixedDuration(undefined)).toBeUndefined();
  });

  it("stores one unit, and keeps a cleared dwell visible as zero seconds", () => {
    expect(nextFixedDuration({ hours: 2 })).toEqual({ hours: 2 });
    expect(nextFixedDuration({ minutes: 15 })).toEqual({ minutes: 15 });
    expect(nextFixedDuration({ seconds: 30 })).toEqual({ seconds: 30 });
    expect(nextFixedDuration(undefined)).toEqual({ seconds: 0 });
  });
});
