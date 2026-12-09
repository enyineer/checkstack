import { describe, expect, test } from "bun:test";
import type { StatusOrNeutral } from "@checkstack/common";
import type {
  IncidentSeverity,
  IncidentStatus,
} from "@checkstack/incident-common";
import {
  presentIncidentSeverity,
  presentIncidentStatus,
} from "./badges.logic";

describe("presentIncidentStatus", () => {
  const cases: Array<[IncidentStatus, string]> = [
    ["investigating", "Investigating"],
    ["identified", "Identified"],
    ["fixing", "Fixing"],
    ["monitoring", "Monitoring"],
    ["resolved", "Resolved"],
  ];

  test.each(cases)("maps %s to the label %s", (status, label) => {
    expect(presentIncidentStatus(status)).toEqual({ label });
  });

  test("carries NO status kind: severity owns the row's hue", () => {
    // An incident shows severity AND status; colouring both puts two competing
    // scales on one line (a red "Investigating" beside an amber "Major" reads
    // as a contradiction). A status returned here would be unused weight that
    // invites re-colouring the status later.
    for (const [status] of cases) {
      expect(presentIncidentStatus(status)).not.toHaveProperty("status");
    }
  });
});

describe("presentIncidentSeverity", () => {
  const cases: Array<[IncidentSeverity, StatusOrNeutral, string]> = [
    ["critical", "down", "Critical"],
    ["major", "degraded", "Major"],
    ["minor", "neutral", "Informational"],
  ];

  test.each(cases)(
    "maps %s to status %s + label %s",
    (severity, status, label) => {
      expect(presentIncidentSeverity(severity)).toEqual({ status, label });
    },
  );
});
