import { EVERY_PROBLEM_FILTER } from "@checkstack/oncall-common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import type {
  AttachmentDefinition,
  PolicyDefinition,
  Schedule,
} from "@checkstack/oncall-common";
import { OnCallResolver, type OnCallDirectory } from "./on-call";
import {
  createNativeScheduleProvider,
  createScheduleProviderRegistry,
} from "./providers";
import type { NativeScheduleData, OncallService } from "./service";

const at = new Date("2026-01-14T10:00:00Z"); // week 2 of the rotation below

const schedule = (id: string, name: string): Schedule => ({
  id,
  name,
  description: null,
  timeZone: "UTC",
  providerId: "oncall.native",
  providerConfigRef: null,
  externalScheduleId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

const rotation = (participants: string[]): NativeScheduleData["layers"] => [
  {
    id: "layer",
    name: "Primary",
    position: 0,
    startDate: "2026-01-05",
    handoffTime: "09:00",
    rotationLength: 1,
    rotationUnit: "weeks",
    simultaneous: false,
    participants,
    restrictions: [],
  },
];

interface World {
  schedules: Schedule[];
  layers: Record<string, string[]>;
  attachments: AttachmentDefinition[];
  policies: PolicyDefinition[];
}

function resolverFor(world: World) {
  const service = {
    getScheduleRow: async ({ id }: { id: string }) =>
      world.schedules.find((s) => s.id === id),
    listSchedulesByIds: async ({ ids }: { ids: string[] }) =>
      world.schedules.filter((s) => ids.includes(s.id)),
    loadNativeData: async ({
      schedules,
    }: {
      schedules: Array<{ id: string }>;
    }) =>
      new Map(
        schedules.map((s) => [
          s.id,
          {
            scheduleId: s.id,
            timeZone: "UTC",
            layers: rotation(world.layers[s.id] ?? []),
            overrides: [],
          } satisfies NativeScheduleData,
        ]),
      ),
    listAllSchedules: async () =>
      world.schedules.map((s) => ({ id: s.id, name: s.name })),
    listAttachmentsForTargets: async ({
      targets,
    }: {
      targets: Array<{ kind: string; id: string }>;
    }) =>
      world.attachments.filter((a) =>
        targets.some((t) => t.kind === a.targetKind && t.id === a.targetId),
      ),
    listAllAttachments: async () => world.attachments,
    getPolicyDefinition: async ({ id }: { id: string }) => {
      const policy = world.policies.find((p) => p.id === id);
      return policy ? { ...EVERY_PROBLEM_FILTER, ...policy } : undefined;
    },
    policyAlertFilters: async ({ ids }: { ids: string[] }) =>
      new Map(ids.map((id) => [id, EVERY_PROBLEM_FILTER])),
  } as unknown as OncallService;
  const providers = createScheduleProviderRegistry({
    connections: {
      get: async () => ({
        id: "conn",
        providerId: "oncall-goalert.goalert",
        name: "GoAlert",
        config: {},
      }),
      list: async () => [],
    },
  });
  providers.register({
    owner: { pluginId: "oncall" },
    provider: createNativeScheduleProvider({ service }),
  });
  const directory: OnCallDirectory = {
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, id.toUpperCase()])),
    groupIdsOfSystem: async () => ["group-1"],
    ownerTeamIds: async ({ ids }) => new Map(ids.map((id) => [id, "team-1"])),
    teamMembers: async ({ teamIds }) =>
      new Map(teamIds.map((id) => [id, ["carol", "dave"]])),
    systemNames: async () => new Map(),
    groupMembership: async () => new Map([["group-1", ["sys-1", "sys-2"]]]),
    systemIdsOfTeams: async () => [],
    targetName: async ({ kind, id }) => `${kind}:${id}`,
  };
  return new OnCallResolver({
    service,
    providers,
    directory,
    readExternal: async ({ load, from, to }) => load({ from, to }),
  });
}

const base: World = {
  schedules: [
    schedule("sched-1", "Platform"),
    schedule("sched-2", "Secondary"),
  ],
  layers: { "sched-1": ["alice", "bob"], "sched-2": ["erin"] },
  attachments: [],
  policies: [],
};

describe("OnCallResolver", () => {
  test("tells for many systems at once which have an escalation policy, like one by one", async () => {
    const attach = (
      targetKind: AttachmentDefinition["targetKind"],
      targetId: string,
      policyId: string | null,
    ): AttachmentDefinition => ({
      id: `${targetKind}-${targetId}`,
      targetKind,
      targetId,
      scheduleId: "sched-1",
      policyId,
    });
    const systemIds = ["sys-1", "sys-2", "sys-3"];
    const ask = async (attachments: AttachmentDefinition[]) => [
      ...(
        await resolverFor({ ...base, attachments }).policyFiltersFor({
          systemIds,
        })
      ).keys(),
    ];
    expect(await ask([attach("group", "group-1", "pol")])).toEqual([
      "sys-1",
      "sys-2",
    ]);
    // The system's own attachment wins, and it only names a schedule.
    expect(
      await ask([attach("group", "group-1", "pol"), attach("system", "sys-1", null)]),
    ).toEqual(["sys-2"]);
    expect(await ask([attach("team", "team-1", "pol")])).toEqual(systemIds);
    expect(await ask([attach("system", "sys-1", null)])).toEqual([]);
  });

  test("names the people an alert of each system reaches", async () => {
    const attachment = (
      targetKind: AttachmentDefinition["targetKind"],
      targetId: string,
      scheduleId: string,
    ): AttachmentDefinition => ({
      id: `${targetKind}-${targetId}`,
      targetKind,
      targetId,
      scheduleId,
      policyId: null,
    });
    const people = await resolverFor({
      ...base,
      attachments: [
        attachment("group", "group-1", "sched-1"),
        attachment("system", "sys-1", "sched-2"),
      ],
    }).peopleAlertedFor({ systemIds: ["sys-1", "sys-2", "sys-3"], at });
    expect(Object.fromEntries(people)).toEqual({
      "sys-1": ["erin"],
      "sys-2": ["bob"],
    });
  });

  test("answers who is on call on many schedules at once: a person, a gap, and unknown", async () => {
    const world: World = {
      ...base,
      schedules: [
        ...base.schedules,
        schedule("empty", "Nobody added"),
        {
          ...schedule("external", "GoAlert rotation"),
          providerId: "oncall-goalert.goalert",
        },
      ],
    };
    const answer = await resolverFor(world).currentForSchedules({
      scheduleIds: ["sched-1", "sched-2", "empty", "external", "gone"],
      at,
    });
    expect(answer["sched-1"]).toEqual({
      current: [{ userId: "bob", name: "BOB" }],
      unknownReason: null,
    });
    expect(answer["sched-2"]!.current.map((p) => p.name)).toEqual(["ERIN"]);
    expect(answer.empty).toEqual({ current: [], unknownReason: null });
    // The provider is not installed: "unknown", never "nobody".
    expect(answer.external!.current).toEqual([]);
    expect(answer.external!.unknownReason).toContain("not installed");
    expect(Object.keys(answer)).not.toContain("gone");
  });

  test("a system with nothing attached has nobody on call", async () => {
    const result = await resolverFor(base).resolveForSystem({
      systemId: "sys-1",
      at,
    });
    expect(result.attached).toBe(false);
    expect(result.current).toEqual([]);
    expect(result.source).toBeNull();
  });

  test("the system's own attachment answers: current, next and names", async () => {
    const result = await resolverFor({
      ...base,
      attachments: [
        {
          id: "a",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "sched-1",
          policyId: null,
        },
      ],
    }).resolveForSystem({ systemId: "sys-1", at });
    expect(result.attached).toBe(true);
    expect(result.source).toEqual({
      kind: "system",
      id: "sys-1",
      name: "system:sys-1",
    });
    expect(result.schedule).toEqual({ id: "sched-1", name: "Platform" });
    // Week 2 of [alice, bob] is bob; the next handoff is alice on 2026-01-19.
    expect(result.current.map((s) => s.user)).toEqual([
      { userId: "bob", name: "BOB" },
    ]);
    expect(result.next.map((s) => s.user.userId)).toEqual(["alice"]);
    expect(result.next[0]!.start.toISOString()).toBe(
      "2026-01-19T09:00:00.000Z",
    );
    // No policy: one synthetic level on the schedule.
    expect(result.escalation).toHaveLength(1);
    expect(result.escalation[0]!.users.map((u) => u.userId)).toEqual(["bob"]);
  });

  test("a system inherits its group's attachment, and its own wins when both exist", async () => {
    const attachments: AttachmentDefinition[] = [
      {
        id: "g",
        targetKind: "group",
        targetId: "group-1",
        scheduleId: "sched-2",
        policyId: null,
      },
    ];
    const resolver = resolverFor({ ...base, attachments });
    const inherited = await resolver.resolveForSystem({
      systemId: "sys-1",
      at,
    });
    expect(inherited.source?.kind).toBe("group");
    expect(inherited.current.map((s) => s.user.userId)).toEqual(["erin"]);

    const own = await resolverFor({
      ...base,
      attachments: [
        ...attachments,
        {
          id: "s",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "sched-1",
          policyId: null,
        },
      ],
    }).resolveForSystem({ systemId: "sys-1", at });
    expect(own.source?.kind).toBe("system");
    expect(own.current.map((s) => s.user.userId)).toEqual(["bob"]);
  });

  test("a system falls back to the team that owns it", async () => {
    const result = await resolverFor({
      ...base,
      attachments: [
        {
          id: "t",
          targetKind: "team",
          targetId: "team-1",
          scheduleId: "sched-2",
          policyId: null,
        },
      ],
    }).resolveForSystem({ systemId: "sys-1", at });
    expect(result.source).toEqual({
      kind: "team",
      id: "team-1",
      name: "team:team-1",
    });
  });

  test("a group resolves its own attachment, else its owning team's", async () => {
    const result = await resolverFor({
      ...base,
      attachments: [
        {
          id: "t",
          targetKind: "team",
          targetId: "team-1",
          scheduleId: "sched-1",
          policyId: null,
        },
      ],
    }).resolveForGroup({ groupId: "group-9", at });
    expect(result.source?.kind).toBe("team");
  });

  test("a team resolves only its own attachment", async () => {
    const world: World = {
      ...base,
      attachments: [
        {
          id: "t",
          targetKind: "team",
          targetId: "team-1",
          scheduleId: "sched-1",
          policyId: null,
        },
      ],
    };
    const resolver = resolverFor(world);
    expect(
      (await resolver.resolveForTeam({ teamId: "team-1", at })).attached,
    ).toBe(true);
    expect(
      (await resolver.resolveForTeam({ teamId: "team-2", at })).attached,
    ).toBe(false);
  });

  test("a policy resolves every level: schedules, users and team members", async () => {
    const result = await resolverFor({
      ...base,
      policies: [
        {
          id: "pol",
          name: "Standard",
          repeatCount: 1,
          levels: [
            {
              id: "l1",
              position: 0,
              timeoutMinutes: 5,
              callFlowId: null,
              targets: [{ kind: "schedule", id: "sched-1" }],
            },
            {
              id: "l2",
              position: 1,
              timeoutMinutes: 20,
              callFlowId: "flow-1",
              targets: [
                { kind: "schedule", id: "sched-2" },
                { kind: "user", id: "boss" },
              ],
            },
            {
              id: "l3",
              position: 2,
              timeoutMinutes: 30,
              callFlowId: null,
              targets: [{ kind: "team", id: "team-9" }],
            },
          ],
        },
      ],
      attachments: [
        {
          id: "s",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "sched-1",
          policyId: "pol",
        },
      ],
    }).resolveForSystem({ systemId: "sys-1", at });
    expect(result.policy).toEqual({
      id: "pol",
      name: "Standard",
      ...EVERY_PROBLEM_FILTER,
    });
    expect(result.repeatCount).toBe(1);
    expect(result.escalation.map((l) => l.users.map((u) => u.userId))).toEqual([
      ["bob"],
      ["erin", "boss"],
      ["carol", "dave"],
    ]);
    expect(result.escalation.map((l) => l.timeoutMinutes)).toEqual([5, 20, 30]);
    expect(result.escalation[1]!.callFlowId).toBe("flow-1");
    expect(result.escalation[1]!.users[1]!.name).toBe("BOSS");
  });

  test("a schedule whose provider is missing answers unknown with the reason, never throws", async () => {
    const world: World = {
      ...base,
      schedules: [
        {
          ...schedule("ext", "Mirror"),
          providerId: "oncall-goalert.goalert",
          externalScheduleId: "x",
        },
      ],
      attachments: [
        {
          id: "s",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "ext",
          policyId: null,
        },
      ],
    };
    const result = await resolverFor(world).resolveForSystem({
      systemId: "sys-1",
      at,
    });
    expect(result.attached).toBe(true);
    expect(result.current).toEqual([]);
    expect(result.unknownReason).toContain("not installed");
    expect(result.unknownReason).toContain("Mirror");
  });

  test("a missing provider on ONE schedule of a policy leaves the rest of the chain intact", async () => {
    const world: World = {
      ...base,
      schedules: [
        schedule("sched-1", "Primary"),
        {
          ...schedule("ext", "Mirror"),
          providerId: "oncall-pagerduty.pagerduty",
          externalScheduleId: "x",
        },
      ],
      layers: { "sched-1": ["alice"] },
      policies: [
        {
          id: "pol",
          name: "Mixed",
          repeatCount: 0,
          levels: [
            {
              id: "a",
              position: 0,
              timeoutMinutes: 5,
              callFlowId: null,
              targets: [{ kind: "schedule", id: "sched-1" }],
            },
            {
              id: "b",
              position: 1,
              timeoutMinutes: 5,
              callFlowId: null,
              targets: [
                { kind: "schedule", id: "ext" },
                { kind: "user", id: "boss" },
              ],
            },
          ],
        },
      ],
      attachments: [
        {
          id: "s",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "sched-1",
          policyId: "pol",
        },
      ],
    };
    const result = await resolverFor(world).resolveForSystem({
      systemId: "sys-1",
      at,
    });
    expect(result.unknownReason).toContain("Mirror");
    expect(result.escalation[1]!.users.map((u) => u.userId)).toEqual(["boss"]);
  });

  test("an external user without a Checkstack account is on call by name, not by id", async () => {
    const world: World = {
      ...base,
      schedules: [
        {
          ...schedule("ext", "Mirror"),
          providerId: "oncall-goalert.goalert",
          providerConfigRef: "conn",
          externalScheduleId: "x",
        },
      ],
      attachments: [
        {
          id: "s",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "ext",
          policyId: null,
        },
      ],
    };
    const resolver = resolverFor(world);
    // Register an external provider next to the native one.
    const registry = (
      resolver as unknown as {
        deps: { providers: ReturnType<typeof createScheduleProviderRegistry> };
      }
    ).deps.providers;
    registry.register({
      owner: { pluginId: "oncall-goalert" },
      provider: {
        id: "goalert",
        label: "GoAlert",
        capabilities: { shifts: true, alerts: false },
        config: new Versioned({ version: 1, schema: z.object({}) }),
        testConnection: async () => ({ ok: true, message: "ok" }),
        listShifts: async ({ from, to }) => ({
          shifts: [
            {
              userRef: {
                externalId: "g-1",
                name: "Gina",
                email: null,
                checkstackUserId: null,
              },
              start: from,
              end: to,
            },
          ],
          nextCursor: null,
        }),
        listSchedules: async () => ({ schedules: [], nextCursor: null }),
      },
    });
    // The external provider needs a connection: the schedule's reference.
    const result = await resolver.resolveForSystem({ systemId: "sys-1", at });
    expect(result.current.map((s) => s.user)).toEqual([
      { userId: null, name: "Gina" },
    ]);
  });
});
