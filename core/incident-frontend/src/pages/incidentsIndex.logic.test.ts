import { describe, expect, it } from "bun:test";
import {
  filterBySystem,
  incidentDisplayId,
  openIncidentBadgeLabel,
  systemFilterFromSearch,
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

describe("systemFilterFromSearch", () => {
  it("reads ?system=", () => {
    expect(
      systemFilterFromSearch({ searchParams: new URLSearchParams("system=s1") }),
    ).toBe("s1");
  });
  it("accepts the legacy ?systemId=", () => {
    expect(
      systemFilterFromSearch({
        searchParams: new URLSearchParams("systemId=s2"),
      }),
    ).toBe("s2");
  });
  it("prefers ?system= over ?systemId=", () => {
    expect(
      systemFilterFromSearch({
        searchParams: new URLSearchParams("system=a&systemId=b"),
      }),
    ).toBe("a");
  });
  it("is undefined when neither is set", () => {
    expect(
      systemFilterFromSearch({ searchParams: new URLSearchParams("") }),
    ).toBeUndefined();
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
