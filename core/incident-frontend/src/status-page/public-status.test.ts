import { describe, expect, it } from "bun:test";
import { statusKindStyles } from "@checkstack/ui";
import { INCIDENT_SEVERITIES, INCIDENT_STATUSES } from "@checkstack/incident-common";
import { presentIncidentSeverity, presentIncidentStatus } from "../utils/badges.logic";
import {
  incidentStatusKind,
  incidentStatusLabel,
  severityStatus,
} from "./public-status";

describe("severityStatus", () => {
  it("maps each incident severity to its canonical status", () => {
    expect(severityStatus("critical")).toBe("down");
    expect(severityStatus("major")).toBe("degraded");
    expect(severityStatus("minor")).toBe("neutral");
  });

  it("is the app's own mapping for every severity (cannot drift)", () => {
    for (const severity of INCIDENT_SEVERITIES) {
      expect(severityStatus(severity)).toBe(presentIncidentSeverity(severity).status);
    }
  });

  it("does NOT render minor as the gray 'nodata' status (regression)", () => {
    expect(severityStatus("minor")).not.toBe("nodata");
  });

  it("falls back to the nodata status for unrecognized severities", () => {
    expect(severityStatus("weird")).toBe("nodata");
  });
});

describe("incidentStatusKind", () => {
  it("maps each incident status to its status", () => {
    expect(incidentStatusKind("investigating")).toBe("degraded");
    expect(incidentStatusKind("identified")).toBe("degraded");
    expect(incidentStatusKind("fixing")).toBe("degraded");
    expect(incidentStatusKind("monitoring")).toBe("neutral");
    expect(incidentStatusKind("resolved")).toBe("up");
  });

  it("renders monitoring through the neutral status (the timeline dot is neutral gray)", () => {
    const kind = incidentStatusKind("monitoring");
    expect(kind).toBe("neutral");
    expect(statusKindStyles[kind].fill).toBe(statusKindStyles.neutral.fill);
  });

  it("covers every lifecycle status and falls back to nodata for an unknown one", () => {
    for (const status of INCIDENT_STATUSES) {
      expect(incidentStatusKind(status)).not.toBe("nodata");
      expect(incidentStatusLabel(status)).toBe(presentIncidentStatus(status).label);
    }
    expect(incidentStatusKind("weird")).toBe("nodata");
    expect(incidentStatusLabel("weird")).toBe("weird");
  });
});
