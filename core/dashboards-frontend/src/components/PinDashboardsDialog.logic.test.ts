import { describe, expect, it } from "bun:test";
import { searchLocalResources } from "@checkstack/ui";
import { capPicked, dashboardPickerName, pickerEmptyText } from "./PinDashboardsDialog";

describe("pickerEmptyText", () => {
  it("says when the caller can open no dashboard at all", () => {
    expect(pickerEmptyText({ total: 0 })).toBe("There are no dashboards you can open yet.");
  });

  it("says when everything is already pinned", () => {
    expect(pickerEmptyText({ total: 2 })).toBe(
      "Every dashboard you can open is already pinned.",
    );
  });
});

describe("capPicked", () => {
  it("keeps the picks in order up to the room left", () => {
    expect(capPicked({ next: ["a", "b", "c"], room: 2 })).toEqual(["a", "b"]);
    expect(capPicked({ next: ["a"], room: 2 })).toEqual(["a"]);
  });

  it("handles a cleared or single value", () => {
    expect(capPicked({ next: undefined, room: 2 })).toEqual([]);
    expect(capPicked({ next: "a", room: 2 })).toEqual(["a"]);
    expect(capPicked({ next: ["a"], room: 0 })).toEqual([]);
  });
});

describe("dashboardPickerName", () => {
  it("makes tags searchable in the picker", () => {
    const items = [
      { id: "1", name: dashboardPickerName({ title: "Payments", tags: ["ops"] }) },
      { id: "2", name: dashboardPickerName({ title: "Search", tags: [] }) },
    ];
    expect(searchLocalResources({ items, query: "ops", offset: 0 }).items).toEqual([
      { id: "1", name: "Payments (ops)" },
    ]);
  });
});
