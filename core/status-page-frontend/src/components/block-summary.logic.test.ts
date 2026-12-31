import { describe, expect, it } from "bun:test";
import {
  blockSummary,
  configCounts,
  configListNoun,
} from "./block-summary.logic";

describe("configListNoun", () => {
  it("turns config keys into readable singular nouns", () => {
    expect(configListNoun({ key: "systemIds" })).toBe("system");
    expect(configListNoun({ key: "groupIds" })).toBe("group");
    expect(configListNoun({ key: "excludedSystemIds" })).toBe("excluded system");
    expect(configListNoun({ key: "items" })).toBe("item");
  });
});

describe("configCounts", () => {
  it("counts every non-empty list and ignores scalars and empty lists", () => {
    expect(
      configCounts({
        config: { systemIds: ["a", "b"], groupIds: [], limit: 5, items: ["x"] },
      }),
    ).toEqual(["2 systems", "1 item"]);
  });
});

describe("blockSummary", () => {
  it("names the widget and what it shows", () => {
    expect(
      blockSummary({
        displayName: "System health",
        config: { items: [{ systemId: "a" }, { systemId: "b" }, { systemId: "c" }] },
      }),
    ).toBe("System health · 3 systems");
  });

  it("leads with the block heading when the author set one", () => {
    expect(
      blockSummary({ label: " Core ", displayName: "Incidents", config: {} }),
    ).toBe("Core (Incidents)");
  });

  it("does not repeat the widget name when the heading is the same", () => {
    expect(
      blockSummary({ label: "Incidents", displayName: "Incidents", config: {} }),
    ).toBe("Incidents");
    expect(
      blockSummary({ label: "incidents ", displayName: "Incidents", config: { systemIds: ["a"] } }),
    ).toBe("Incidents · 1 system");
  });
});
