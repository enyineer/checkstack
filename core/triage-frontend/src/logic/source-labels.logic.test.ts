import { describe, expect, it } from "bun:test";
import { sourceTitle, sourceTitles } from "./source-labels.logic";

describe("sourceTitle", () => {
  it("uses the label the backend sent for the source", () => {
    expect(
      sourceTitle({
        sourceId: "acme.widgets",
        labels: { "acme.widgets": "Widgets" },
      }),
    ).toBe("Widgets");
  });
  it("humanizes the id when the backend sent no label", () => {
    expect(sourceTitle({ sourceId: "my-new_source", labels: {} })).toBe(
      "My new source",
    );
    expect(sourceTitle({ sourceId: "status-page" })).toBe("Status page");
  });
});

describe("sourceTitles", () => {
  it("joins titles in order", () => {
    expect(
      sourceTitles({
        sourceIds: ["incident", "healthcheck"],
        labels: { incident: "Incidents", healthcheck: "Health checks" },
      }),
    ).toBe("Incidents, Health checks");
  });
});
