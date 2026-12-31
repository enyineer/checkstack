import { describe, expect, it } from "bun:test";
import {
  byUrgency,
  filterBySystem,
  incidentDisplayId,
  openIncidentBadgeLabel,
} from "./incidentsIndex.logic";

describe("openIncidentBadgeLabel", () => {
  it("uses the singular for one incident", () => {
    expect(openIncidentBadgeLabel({ count: 1 })).toBe("1 open incident");
  });
  it("uses the plural otherwise", () => {
    expect(openIncidentBadgeLabel({ count: 3 })).toBe("3 open incidents");
  });
});

describe("incidentDisplayId", () => {
  it("renders INC-<n> when the incident has a number", () => {
    expect(incidentDisplayId({ incident: { id: "i", number: 42 } })).toBe("INC-42");
  });
  it("renders nothing without a number", () => {
    expect(incidentDisplayId({ incident: { id: "i" } })).toBeUndefined();
    expect(incidentDisplayId({ incident: { id: "i", number: null } })).toBeUndefined();
    expect(incidentDisplayId({ incident: { id: "i", number: 0 } })).toBeUndefined();
  });
});

describe("filterBySystem", () => {
  const items = [
    { id: "1", systemIds: ["a"] },
    { id: "2", systemIds: ["a", "b"] },
    { id: "3", systemIds: [] },
  ];
  it("returns everything without a system", () => {
    expect(filterBySystem({ items, systemId: undefined })).toHaveLength(3);
  });
  it("keeps only incidents affecting the system", () => {
    expect(
      filterBySystem({ items, systemId: "b" }).map((item) => item.id),
    ).toEqual(["2"]);
  });
});

describe("byUrgency", () => {
  const incident = (
    id: string,
    severity: "minor" | "major" | "critical",
    status: "investigating" | "resolved",
    day: number,
  ) => ({ id, severity, status, createdAt: new Date(Date.UTC(2026, 0, day)) });

  it("puts open incidents first, the worst of them on top, then the newest", () => {
    const items = [
      incident("resolved-critical", "critical", "resolved", 9),
      incident("major-old", "major", "investigating", 1),
      incident("resolved-minor-newer", "minor", "resolved", 10),
      incident("major-new", "major", "investigating", 5),
      incident("critical", "critical", "investigating", 2),
    ];
    expect(byUrgency({ items }).map((item) => item.id)).toEqual([
      "critical",
      "major-new",
      "major-old",
      "resolved-minor-newer",
      "resolved-critical",
    ]);
    // The list it was given stays as it is.
    expect(items[0]?.id).toBe("resolved-critical");
  });
});
