import { describe, expect, it } from "bun:test";
import { conspicuousStreamIds, linkedStreamsSummary } from "./linkedStreams.logic";

const streams = [{ id: "a" }, { id: "b" }];

describe("linkedStreamsSummary", () => {
  it("says how many streams stood out", () => {
    const conspicuous = conspicuousStreamIds({
      statuses: [
        { id: "a", name: "A", systemIds: [], lastImportantEvent: { type: "spike", ts: new Date() } },
        { id: "b", name: "B", systemIds: [], lastImportantEvent: null },
      ],
    });
    expect(linkedStreamsSummary({ streams, conspicuous })).toBe(
      "2 streams, 1 unusual in the last 24 hours",
    );
  });

  it("claims nothing while it is unknown", () => {
    expect(linkedStreamsSummary({ streams, conspicuous: undefined })).toBe("2 streams");
    expect(linkedStreamsSummary({ streams, conspicuous: new Set() })).toBe(
      "2 streams, nothing unusual in the last 24 hours",
    );
  });
});
