import { describe, expect, it } from "bun:test";
import { sourceTitle, sourceTitles } from "./source-labels.logic";

describe("sourceTitle", () => {
  it("maps known source ids to readable titles", () => {
    expect(sourceTitle({ sourceId: "slo" })).toBe("SLOs");
    expect(sourceTitle({ sourceId: "status-page" })).toBe("Status pages");
  });
  it("humanizes an unmapped id instead of printing it raw", () => {
    expect(sourceTitle({ sourceId: "my-new_source" })).toBe("My new source");
  });
});

describe("sourceTitles", () => {
  it("joins titles in order", () => {
    expect(sourceTitles({ sourceIds: ["incident", "healthcheck"] })).toBe(
      "Incidents, Health checks",
    );
  });
});
