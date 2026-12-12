import { describe, expect, it } from "bun:test";
import {
  formatIncidentReference,
  incidentNumberFromSearch,
  parseIncidentReference,
} from "./reference";

describe("incident references", () => {
  it("formats INC-<n>", () => {
    expect(formatIncidentReference({ number: 208 })).toBe("INC-208");
  });

  it("parses references case-insensitively, with or without the dash", () => {
    expect(parseIncidentReference("INC-208")).toBe(208);
    expect(parseIncidentReference(" inc-7 ")).toBe(7);
    expect(parseIncidentReference("INC208")).toBe(208);
  });

  it("rejects non-references (uuids, bare numbers, zero, junk)", () => {
    for (const value of [
      "5f0c6a1e-1111-4222-8333-944444444444",
      "208",
      "INC-0",
      "INC-",
      "INC-12a",
      "incident-3",
    ]) {
      expect(parseIncidentReference(value)).toBeUndefined();
    }
  });

  it("search accepts a reference, a bare number or #number", () => {
    expect(incidentNumberFromSearch("INC-42")).toBe(42);
    expect(incidentNumberFromSearch("42")).toBe(42);
    expect(incidentNumberFromSearch("#42")).toBe(42);
    expect(incidentNumberFromSearch("database outage")).toBeUndefined();
    expect(incidentNumberFromSearch("0")).toBeUndefined();
  });
});
