import { describe, expect, it } from "bun:test";
import {
  shouldStartManual,
  toEntityPickerItems,
} from "./system-entity-picker.logic";

describe("shouldStartManual", () => {
  const known = new Set(["payments-api", "billing"]);

  it("uses the picker for a blank value", () => {
    expect(shouldStartManual({ value: "", knownSystemIds: known })).toBe(false);
  });

  it("uses the picker for a known system id", () => {
    expect(
      shouldStartManual({ value: "payments-api", knownSystemIds: known }),
    ).toBe(false);
  });

  it("falls back to manual entry for an unknown id (preserves round-trip)", () => {
    expect(
      shouldStartManual({ value: "future-system", knownSystemIds: known }),
    ).toBe(true);
  });

  it("falls back to manual entry for a template", () => {
    expect(
      shouldStartManual({
        value: "{{ trigger.payload.system }}",
        knownSystemIds: known,
      }),
    ).toBe(true);
  });

  it("treats a template as manual even against an empty catalog", () => {
    expect(
      shouldStartManual({ value: "{{ x }}", knownSystemIds: new Set() }),
    ).toBe(true);
  });
});

describe("toEntityPickerItems", () => {
  it("maps resolver options to picker rows in order", () => {
    expect(
      toEntityPickerItems({
        options: [
          { value: "b", label: "Billing", description: "b" },
          { value: "a", label: "API" },
        ],
      }),
    ).toEqual([
      { id: "b", label: "Billing", description: "b" },
      { id: "a", label: "API", description: "a" },
    ]);
  });

  it("returns no rows when nothing is contributed", () => {
    expect(toEntityPickerItems({ options: [] })).toEqual([]);
  });
});
