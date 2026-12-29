import { describe, expect, test } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { catalogAccess } from "@checkstack/catalog-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import type { AttachmentDefinition, Schedule } from "@checkstack/oncall-common";
import type { OnCallDirectory, OnCallResolver } from "./on-call";
import type { OncallService } from "./service";
import {
  candidateSystemIds,
  createOnCallTaskSource,
  keepEffectiveAssignments,
  onCallTasks,
} from "./triage-source";

const att = (
  id: string,
  targetKind: AttachmentDefinition["targetKind"],
  targetId: string,
  scheduleId: string,
): AttachmentDefinition => ({
  id,
  targetKind,
  targetId,
  scheduleId,
  policyId: null,
});

describe("candidateSystemIds", () => {
  test("collects systems from system and group attachments of on-call schedules only", () => {
    expect(
      candidateSystemIds({
        onCallScheduleIds: new Set(["mine"]),
        attachments: [
          att("1", "system", "sys-a", "mine"),
          att("2", "system", "sys-b", "other"),
          att("3", "group", "g1", "mine"),
        ],
        groupMembers: new Map([["g1", ["sys-c", "sys-d"]]]),
        teamSystemIds: ["sys-t"],
      }).toSorted(),
    ).toEqual(["sys-a", "sys-c", "sys-d"]);
  });

  test("a team attachment of an on-call schedule brings in the team's systems", () => {
    expect(
      candidateSystemIds({
        onCallScheduleIds: new Set(["mine"]),
        attachments: [att("1", "team", "team-1", "mine")],
        groupMembers: new Map(),
        teamSystemIds: ["sys-t1", "sys-t2"],
      }).toSorted(),
    ).toEqual(["sys-t1", "sys-t2"]);
  });
});

describe("keepEffectiveAssignments", () => {
  const onCall = new Set(["mine"]);

  test("a system with its own attachment to another schedule is not mine even if its group's is", () => {
    const out = keepEffectiveAssignments({
      candidates: ["sys-a"],
      onCallScheduleIds: onCall,
      attachments: [
        att("1", "group", "g1", "mine"),
        att("2", "system", "sys-a", "other"),
      ],
      groupMembers: new Map([["g1", ["sys-a"]]]),
      ownerTeamBySystem: new Map(),
    });
    expect(out).toEqual([]);
  });

  test("a group attachment beats the owning team's", () => {
    const out = keepEffectiveAssignments({
      candidates: ["sys-a"],
      onCallScheduleIds: onCall,
      attachments: [
        att("1", "group", "g1", "mine"),
        att("2", "team", "team-1", "other"),
      ],
      groupMembers: new Map([["g1", ["sys-a"]]]),
      ownerTeamBySystem: new Map([["sys-a", "team-1"]]),
    });
    expect(out).toEqual([{ systemId: "sys-a", scheduleId: "mine" }]);
  });

  test("a team attachment only counts for the systems that team owns", () => {
    const out = keepEffectiveAssignments({
      candidates: ["owned", "foreign"],
      onCallScheduleIds: onCall,
      attachments: [att("1", "team", "team-1", "mine")],
      groupMembers: new Map(),
      ownerTeamBySystem: new Map([
        ["owned", "team-1"],
        ["foreign", "team-2"],
      ]),
    });
    expect(out.map((a) => a.systemId)).toEqual(["owned"]);
  });
});

describe("onCallTasks", () => {
  test("one on_call task per assignment, sorted by system name", () => {
    const tasks = onCallTasks({
      assignments: [
        { systemId: "s2", scheduleId: "x" },
        { systemId: "s1", scheduleId: "x" },
      ],
      systemNames: new Map([
        ["s1", "checkout"],
        ["s2", "search"],
      ]),
      scheduleNames: new Map([["x", "Platform rotation"]]),
    });
    expect(tasks.map((t) => t.title)).toEqual([
      "You are on call for checkout",
      "You are on call for search",
    ]);
    expect(tasks[0]).toMatchObject({
      localId: "on-call:s1",
      kind: "oncall.on-call",
      systemId: "s1",
      detail: "Platform rotation",
    });
    expect(tasks[0]!.href).toContain("s1");
  });
});

describe("createOnCallTaskSource", () => {
  const globalRule = `${catalogAccess.system.read.pluginId}.${catalogAccess.system.read.id}`;
  const userWith = (accessRules: string[]): AuthUser =>
    ({
      type: "user",
      id: "alice",
      accessRules,
      teamIds: [],
    }) as unknown as AuthUser;
  const user = userWith([globalRule]);
  // The team-scoped user may read no system: the resolver admits none.
  const accessResolver: SystemAccessResolver = {
    accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) =>
      hasGlobalAccess ? systemIds : [],
  };

  const schedule: Schedule = {
    id: "mine",
    name: "Platform",
    description: null,
    timeZone: "UTC",
    providerId: "oncall.native",
    providerConfigRef: null,
    externalScheduleId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  function source({ onCallNow }: { onCallNow: boolean }) {
    const service = {
      listAllAttachments: async () => [att("1", "system", "sys-a", "mine")],
      listSchedulesByIds: async () => [schedule],
      listNativeScheduleIdsOfUser: async () => ["mine"],
    } as unknown as OncallService;
    const now = new Date("2026-01-14T10:00:00Z");
    const resolver = {
      shiftsOf: async () => ({
        shifts: onCallNow
          ? [
              {
                userId: "alice",
                start: new Date("2026-01-14T00:00:00Z"),
                end: new Date("2026-01-15T00:00:00Z"),
              },
            ]
          : [
              {
                userId: "bob",
                start: new Date("2026-01-14T00:00:00Z"),
                end: new Date("2026-01-15T00:00:00Z"),
              },
            ],
        people: new Map(),
      }),
    } as unknown as OnCallResolver;
    const directory = {
      groupMembership: async () => new Map(),
      systemIdsOfTeams: async () => [],
      ownerTeamIds: async () => new Map(),
      systemNames: async () => new Map([["sys-a", "checkout"]]),
    } as unknown as OnCallDirectory;
    return createOnCallTaskSource({
      service,
      resolver,
      directory,
      accessResolver,
      isBuiltinProvider: (providerId) => providerId === "oncall.native",
      now: () => now,
    });
  }

  test("a user on call now gets a task for the attached system", async () => {
    const result = await source({ onCallNow: true }).readForPrincipal({
      principal: user,
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.title)).toEqual([
      "You are on call for checkout",
    ]);
  });

  test("a user who is not on call now gets nothing", async () => {
    const result = await source({ onCallNow: false }).readForPrincipal({
      principal: user,
      systemIds: null,
    });
    expect(result.tasks).toEqual([]);
  });

  test("the Home scope narrows the tasks", async () => {
    const result = await source({ onCallNow: true }).readForPrincipal({
      principal: user,
      systemIds: ["other"],
    });
    expect(result.tasks).toEqual([]);
  });

  test("a team-scoped user is not told about a system they cannot read", async () => {
    const result = await source({ onCallNow: true }).readForPrincipal({
      principal: userWith([]),
      systemIds: null,
    });
    expect(result.tasks).toEqual([]);
  });

  test("only users can be on call", async () => {
    const result = await source({ onCallNow: true }).readForPrincipal({
      principal: { type: "service", id: "svc" } as unknown as AuthUser,
      systemIds: null,
    });
    expect(result).toEqual({ accessible: true, tasks: [] });
  });
});
