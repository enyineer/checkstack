import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  incidentSeverityToKind,
  incidentSeverityLabel,
} from "./status-kind";
import { IncidentSeverityEnum } from ".";

describe("incidentSeverityToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of IncidentSeverityEnum.options) {
      const kind = incidentSeverityToKind({ severity: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"critical": "down", "major": "degraded", "minor": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(incidentSeverityToKind({ severity: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("incidentSeverityLabel", () => {
  it("presents a minor incident as Informational (stored value stays minor)", () => {
    expect(incidentSeverityLabel({ severity: "minor" })).toBe("Informational");
    expect(incidentSeverityLabel({ severity: "major" })).toBe("Major");
    expect(incidentSeverityLabel({ severity: "critical" })).toBe("Critical");
  });

  it("labels every enum value", () => {
    for (const value of IncidentSeverityEnum.options) {
      expect(incidentSeverityLabel({ severity: value }).length).toBeGreaterThan(0);
    }
  });
});
