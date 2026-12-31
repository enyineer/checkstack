import { describe, expect, it } from "bun:test";
import type { IncidentWithSystems } from "@checkstack/incident-common";
import {
  buildIncidentActivity,
  buildIncidentSituation,
  createIncidentHubContributor,
  INCIDENT_HUB_SOURCE_ID,
} from "./system-hub";

function incident(
  overrides: Partial<IncidentWithSystems> & { id: string },
): IncidentWithSystems {
  return {
    number: 1,
    reference: "INC-1",
    title: "Checkout down",
    status: "investigating",
    severity: "major",
    suppressNotifications: false,
    healthOverride: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T01:00:00Z"),
    systemIds: ["sys-1"],
    ...overrides,
  };
}

describe("buildIncidentSituation", () => {
  it("lists open incidents with reference, href and last update time", () => {
    const part = buildIncidentSituation({
      incidents: [incident({ id: "i1" })],
      lastUpdateAt: new Map([["i1", new Date("2026-01-01T02:00:00Z")]]),
    });
    expect(part.incidents).toEqual([
      {
        id: "i1",
        reference: "INC-1",
        title: "Checkout down",
        status: "investigating",
        statusLabel: "Investigating",
        severity: "major",
        forcesStatus: false,
        lastUpdateAt: new Date("2026-01-01T02:00:00Z"),
        href: "/incidents/i1",
      },
    ]);
    expect(part.status).toBeUndefined();
  });

  it("falls back to updatedAt when the incident has no updates", () => {
    const part = buildIncidentSituation({
      incidents: [incident({ id: "i1" })],
      lastUpdateAt: new Map(),
    });
    expect(part.incidents?.[0]?.lastUpdateAt).toEqual(
      new Date("2026-01-01T01:00:00Z"),
    );
  });

  it("a health override forces the worst status, since the earliest forcing incident", () => {
    const part = buildIncidentSituation({
      incidents: [
        incident({
          id: "i1",
          healthOverride: "degraded",
          createdAt: new Date("2026-01-01T00:00:00Z"),
        }),
        incident({
          id: "i2",
          healthOverride: "unhealthy",
          createdAt: new Date("2026-01-02T00:00:00Z"),
        }),
        incident({
          id: "i3",
          healthOverride: "unhealthy",
          createdAt: new Date("2026-01-03T00:00:00Z"),
        }),
      ],
      lastUpdateAt: new Map(),
    });
    expect(part.status).toEqual({
      status: "down",
      since: new Date("2026-01-02T00:00:00Z"),
      sinceEnvironmentId: null,
      environments: [],
    });
    expect(part.incidents?.every((i) => i.forcesStatus)).toBe(true);
  });
});

describe("buildIncidentActivity", () => {
  it("merges opened and status-change entries newest first and caps at limit", () => {
    const items = buildIncidentActivity({
      rows: {
        opened: [
          {
            id: "i1",
            number: 7,
            title: "Checkout down",
            createdAt: new Date("2026-01-01T00:00:00Z"),
          },
        ],
        statusChanges: [
          {
            updateId: "u1",
            incidentId: "i1",
            number: 7,
            title: "Checkout down",
            statusChange: "identified",
            createdAt: new Date("2026-01-01T01:00:00Z"),
          },
          {
            updateId: "u2",
            incidentId: "i1",
            number: 7,
            title: "Checkout down",
            statusChange: "resolved",
            createdAt: new Date("2026-01-01T02:00:00Z"),
          },
        ],
      },
      limit: 2,
    });
    expect(items.map((i) => i.id)).toEqual([
      `${INCIDENT_HUB_SOURCE_ID}:update:u2`,
      `${INCIDENT_HUB_SOURCE_ID}:update:u1`,
    ]);
    expect(items[0]).toMatchObject({
      kind: "incident",
      title: "Incident INC-7 resolved: Checkout down",
      status: "up",
      href: "/incidents/i1",
    });
    expect(items[1]?.title).toBe(
      "Incident status changed to Identified: Checkout down",
    );
  });
});

describe("change hooks", () => {
  it("refresh a system the incident no longer affects", () => {
    const { changeHooks = [] } = createIncidentHubContributor({
      db: {} as never,
      getIncidentsForSystem: async () => [],
    });
    const updated = changeHooks.find((h) => h.hook.id === "incident.incident.updated");
    expect(
      updated?.systemIds({ systemIds: ["sys-1"], removedSystemIds: ["sys-2"] }),
    ).toEqual(["sys-1", "sys-2"]);
  });
});
