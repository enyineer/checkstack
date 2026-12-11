import { describe, expect, it } from "bun:test";
import { pickerEmptyText } from "./PinDashboardsDialog";

describe("pickerEmptyText", () => {
  it("tells a search miss apart from having nothing to pin", () => {
    expect(pickerEmptyText({ search: " ops ", total: 3 })).toBe(
      "No dashboards match “ops”.",
    );
  });

  it("says when the caller can open no dashboard at all", () => {
    expect(pickerEmptyText({ search: "", total: 0 })).toBe(
      "There are no dashboards you can open yet.",
    );
  });

  it("says when everything is already pinned", () => {
    expect(pickerEmptyText({ search: "", total: 2 })).toBe(
      "Every dashboard you can open is already pinned.",
    );
  });
});
