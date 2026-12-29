import { describe, test, expect, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import type { IncidentWithSystems } from "@checkstack/incident-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import {
  createIncidentTaskSource,
  createIncidentTriageSource,
  deriveIncidentTriageDrafts,
  deriveStaleIncidentTasks,
} from "./triage-source";

const incident = (
  overrides: Partial<IncidentWithSystems>,
): IncidentWithSystems => ({
  id: "inc-1",
  number: 1,
  reference: "INC-1",
  title: "Database down",
  description: undefined,
  status: "investigating",
  severity: "critical",
  suppressNotifications: false,
  healthOverride: null,
  createdAt: new Date("2026-06-01T10:00:00.000Z"),
  updatedAt: new Date("2026-06-01T10:00:00.000Z"),
  systemIds: ["sys-1"],
  ...overrides,
});

const NOW = new Date("2026-06-01T12:00:00.000Z");

describe("deriveIncidentTriageDrafts", () => {
  test("one issue per open incident and system, keyed and gated on the incident", () => {
    const drafts = deriveIncidentTriageDrafts({
      incidentsBySystem: {
        "sys-1": [
          incident({}),
          incident({ id: "inc-2", severity: "major", title: "Slow API" }),
          incident({ id: "inc-3", status: "resolved" }),
        ],
      },
    });
    expect(
      drafts.map((d) => [d.dedupeKey, d.severity, d.title, d.detail]),
    ).toEqual([
      ["inc-1", "critical", "Database down", "Critical incident"],
      ["inc-2", "error", "Slow API", "Major incident"],
    ]);
    expect(drafts[0]).toMatchObject({
      systemId: "sys-1",
      kind: "incident.incident",
      relatedIncidentId: "inc-1",
      gateResourceId: "inc-1",
      reference: "INC-1",
      href: "/incidents/inc-1",
      since: "2026-06-01T10:00:00.000Z",
    });
  });

  test("a minor incident is informational", () => {
    const [draft] = deriveIncidentTriageDrafts({
      incidentsBySystem: { s: [incident({ severity: "minor" })] },
    });
    expect(draft.severity).toBe("info");
  });
});

describe("createIncidentTriageSource", () => {
  test("reads open incidents through the service", async () => {
    const source = createIncidentTriageSource({
      service: {
        listOpenIncidentsBySystem: mock(async () => ({
          "sys-1": [incident({})],
        })),
      },
    });
    expect(source.id).toBe("incident.issues");
    expect((await source.readAll()).map((d) => d.systemId)).toEqual(["sys-1"]);
  });
});

describe("deriveStaleIncidentTasks", () => {
  test("only incidents without an update for an hour, once each, in scope", () => {
    const tasks = deriveStaleIncidentTasks({
      incidentsBySystem: {
        "sys-1": [
          incident({}),
          incident({ id: "fresh", updatedAt: new Date("2026-06-01T11:30:00Z") }),
        ],
        "sys-2": [incident({}), incident({ id: "other" })],
      },
      systemIds: ["sys-1", "sys-2"],
      now: NOW,
    });
    expect(tasks.map((t) => [t.localId, t.systemId, t.detail])).toEqual([
      ["inc-1", "sys-1", "No update for 2 h"],
      ["other", "sys-2", "No update for 2 h"],
    ]);
  });

  test("respects the scope", () => {
    expect(
      deriveStaleIncidentTasks({
        incidentsBySystem: { "sys-1": [incident({})] },
        systemIds: ["sys-9"],
        now: NOW,
      }),
    ).toEqual([]);
  });
});

describe("createIncidentTaskSource (handler-enforced authz)", () => {
  const service = {
    listOpenIncidentsBySystem: async () => ({
      "sys-1": [incident({}), incident({ id: "inc-2" })],
    }),
  };
  const resolver: SystemAccessResolver = {
    // Only user "u" holds a team MANAGE grant, on inc-2.
    accessibleSystemIds: mock(
      async ({
        userId,
        systemIds,
        action,
        hasGlobalAccess,
      }: {
        userId: string;
        systemIds: string[];
        action: "read" | "operate" | "manage";
        hasGlobalAccess: boolean;
      }) =>
        hasGlobalAccess
          ? systemIds
          : userId === "u" && action !== "read"
          ? systemIds.filter((id) => id === "inc-2")
          : [],
    ),
  };
  const read = (principal: AuthUser) =>
    createIncidentTaskSource({
      service,
      resolver,
      now: () => NOW,
    }).readForPrincipal({ principal, systemIds: null });

  test("a global incident manager gets every stale incident", async () => {
    const result = await read({
      type: "user",
      id: "u",
      accessRules: ["incident.incident.manage"],
    });
    expect(result.tasks.map((t) => t.localId)).toEqual(["inc-1", "inc-2"]);
  });

  test("a team manager gets only incidents their team manages", async () => {
    const result = await read({ type: "user", id: "u", accessRules: [] });
    expect(result).toMatchObject({ accessible: true });
    expect(result.tasks.map((t) => t.localId)).toEqual(["inc-2"]);
  });

  test("a reader without manage and without a team grant gets nothing", async () => {
    const reader = await read({
      type: "user",
      id: "u2",
      accessRules: ["incident.incident.read"],
    });
    expect(reader).toEqual({ accessible: false, tasks: [] });
  });

  test("a service principal gets every stale incident", async () => {
    const result = await read({ type: "service", pluginId: "x" });
    expect(result.tasks).toHaveLength(2);
  });
});
