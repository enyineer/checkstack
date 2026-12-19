import { describe, expect, it } from "bun:test";
import {
  applySignalsFiltersPatch,
  emptySignalsFilters,
} from "@checkstack/telemetry-common";
import {
  addableFilterKeys,
  addFilterPatch,
  buildSignalsChips,
  removeChipPatch,
} from "./signals-page.logic";

const filters = applySignalsFiltersPatch({
  filters: emptySignalsFilters(),
  patch: { stream: ["s1", "s2"], q: "timeout", service: "api" },
});

describe("buildSignalsChips", () => {
  it("labels values with reported options and hides unsupported keys", () => {
    const chips = buildSignalsChips({
      filters,
      supported: ["stream", "q"],
      options: { stream: [{ value: "s1", label: "checkout" }] },
    });
    expect(chips.map((chip) => chip.label)).toEqual([
      "Stream: checkout",
      "Stream: Unknown stream",
      "Text: timeout",
    ]);
  });

  it("never shows a system or stream id while the names load", () => {
    const chips = buildSignalsChips({
      filters: applySignalsFiltersPatch({
        filters: emptySignalsFilters(),
        patch: { system: ["0b6f1c1e-aaaa-bbbb-cccc-123456789012"] },
      }),
      supported: ["system"],
      options: {},
    });
    expect(chips.map((chip) => chip.label)).toEqual(["System: …"]);
  });

  it("labels a trace by a short id rendered through IdText, not the full id", () => {
    const chips = buildSignalsChips({
      filters: applySignalsFiltersPatch({
        filters: emptySignalsFilters(),
        patch: { trace: "a6b5a87402eb55aad213b2b3d10e9999" },
      }),
      supported: ["trace"],
      options: {},
    });
    expect(chips[0]?.label).toBe("Trace a6b5a874");
    expect(chips[0]?.idDisplay).toEqual({ prefix: "Trace", shortId: "a6b5a874" });
    expect(chips[0]?.value).toBe("a6b5a87402eb55aad213b2b3d10e9999");
  });
});

describe("removeChipPatch", () => {
  it("removes one value of a multi-value key", () => {
    expect(
      removeChipPatch({ filters, chip: { filterKey: "stream", value: "s1" } }),
    ).toEqual({ stream: ["s2"] });
  });
  it("clears a single-value key", () => {
    expect(
      removeChipPatch({ filters, chip: { filterKey: "q", value: "timeout" } }),
    ).toEqual({ q: undefined });
  });
});

describe("addFilterPatch", () => {
  it("appends to a multi-value key and sets a single-value key", () => {
    expect(addFilterPatch({ filters, filterKey: "stream", value: "s3" })).toEqual(
      { stream: ["s1", "s2", "s3"] },
    );
    expect(addFilterPatch({ filters, filterKey: "trace", value: "t" })).toEqual({
      trace: "t",
    });
  });
});

describe("addableFilterKeys", () => {
  it("offers supported keys that are multi-valued or unset", () => {
    expect(
      addableFilterKeys({ filters, supported: ["stream", "q", "trace"] }),
    ).toEqual(["stream", "trace"]);
  });
});
