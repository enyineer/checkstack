import { describe, expect, it } from "bun:test";
import {
  inferredDuration,
  numberRangeHint,
  suggestionKind,
  suggestionValues,
} from "./fieldHints.logic";

describe("inferredDuration", () => {
  it("reads the stored unit from a time-keyed number", () => {
    expect(
      inferredDuration({ key: "timeoutMs", propSchema: { type: "integer", minimum: 100 } }),
    ).toEqual({ storedAs: "ms", min: "100ms" });
    expect(
      inferredDuration({ key: "retentionDays", propSchema: { type: "number", minimum: 1, maximum: 365 } }),
    ).toEqual({ storedAs: "d", min: "1d", max: "365d" });
    expect(inferredDuration({ key: "windowMinutes", propSchema: { type: "integer" } })).toEqual({
      storedAs: "min",
    });
    expect(inferredDuration({ key: "intervalSeconds", propSchema: { type: "integer" } })).toEqual({
      storedAs: "s",
    });
    expect(inferredDuration({ key: "ttlHours", propSchema: { type: "number" } })).toEqual({
      storedAs: "h",
    });
  });

  it("leaves other numbers, explicit hints and opt-outs alone", () => {
    expect(inferredDuration({ key: "retries", propSchema: { type: "integer" } })).toBeUndefined();
    expect(inferredDuration({ key: "timeoutMs", propSchema: { type: "string" } })).toBeUndefined();
    expect(
      inferredDuration({ key: "timeoutMs", propSchema: { type: "integer", "x-duration": false } }),
    ).toBeUndefined();
    expect(
      inferredDuration({ key: "budgetDays", propSchema: { type: "integer", "x-unit": "credits" } }),
    ).toBeUndefined();
    expect(inferredDuration({ key: undefined, propSchema: { type: "integer" } })).toBeUndefined();
  });

  it("drops a zero lower bound (any span is at least zero)", () => {
    expect(
      inferredDuration({ key: "delayMs", propSchema: { type: "integer", minimum: 0 } }),
    ).toEqual({ storedAs: "ms" });
  });
});

describe("numberRangeHint", () => {
  it("words the schema bounds", () => {
    expect(numberRangeHint({ propSchema: { type: "integer", minimum: 1, maximum: 10_000_000 } })).toBe(
      "Between 1 and 10,000,000.",
    );
    expect(numberRangeHint({ propSchema: { type: "integer", minimum: 1 } })).toBe("At least 1.");
    expect(numberRangeHint({ propSchema: { type: "integer", maximum: 5 } })).toBe("At most 5.");
    expect(numberRangeHint({ propSchema: { type: "integer" } })).toBeUndefined();
  });

  it("never prints zod's implicit safe-integer bounds", () => {
    expect(
      numberRangeHint({
        propSchema: {
          type: "integer",
          minimum: -Number.MAX_SAFE_INTEGER,
          maximum: Number.MAX_SAFE_INTEGER,
        },
      }),
    ).toBeUndefined();
    expect(
      numberRangeHint({
        propSchema: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
      }),
    ).toBe("At least 1.");
  });
});

describe("suggestionKind", () => {
  it("prefers the explicit x-suggest", () => {
    expect(suggestionKind({ fieldKey: "foo", propSchema: { "x-suggest": "time-zone" } })).toBe("time-zone");
  });
  it("infers from the key", () => {
    expect(suggestionKind({ fieldKey: "timeZone", propSchema: {} })).toBe("time-zone");
    expect(suggestionKind({ fieldKey: "timezone", propSchema: {} })).toBe("time-zone");
    expect(suggestionKind({ fieldKey: "locale", propSchema: {} })).toBe("language-tag");
    expect(suggestionKind({ fieldKey: "name", propSchema: {} })).toBeUndefined();
  });
  it("offers real values", () => {
    expect(suggestionValues({ kind: "time-zone" })).toContain("UTC");
    expect(suggestionValues({ kind: "time-zone" })).toContain("Europe/Berlin");
    expect(suggestionValues({ kind: "language-tag" })).toContain("de-DE");
  });
});
