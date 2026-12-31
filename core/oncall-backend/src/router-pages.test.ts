/**
 * Behavioral authorization tests of the handler-enforced rules of phase 2:
 * what a write that REFERENCES a schedule, policy or team may do, and which
 * pages a caller may see. They run the real middleware chain
 * (`callRouter`), so a handler that stops calling its check fails here.
 */
import { describe, expect, test } from "bun:test";
import {
  callRouter,
  callRouterError,
  servicePrincipal,
  teamPrincipal,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { oncallAccess, oncallResourceTypes } from "@checkstack/oncall-common";
import { authAccess } from "@checkstack/auth-common";
import { catalogAccess } from "@checkstack/catalog-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import { createOncallRouter } from "./router";
import type { PageRow } from "./page-store";

const MANAGE = `oncall.${oncallAccess.schedule.manage.id}`;
const PAGE_READ = `oncall.${oncallAccess.page.read.id}`;
const PAGE_OPERATE = `oncall.${oncallAccess.page.operate.id}`;

const pageRow = (id: string, systemId: string): PageRow =>
  ({
    id,
    systemId,
    problemId: null,
    incidentId: null,
    dedupeKey: `${systemId}:-`,
    title: "t",
    severity: null,
    status: "open",
    source: "manual",
    policyId: null,
    scheduleId: null,
    currentLevel: 0,
    cycle: 0,
    nextEscalationAt: null,
    openedByUserId: null,
    openedAt: new Date("2026-01-01T00:00:00Z"),
    acknowledgedAt: null,
    acknowledgedByUserId: null,
    acknowledgedVia: null,
    resolvedAt: null,
    expiredAt: null,
    updatedAt: new Date(0),
  }) as PageRow;

const viewOf = (r: PageRow) => ({
  id: r.id,
  systemId: r.systemId,
  systemName: null,
  problemId: null,
  incidentId: null,
  title: r.title,
  severity: null,
  status: "open" as const,
  source: "manual" as const,
  policyId: null,
  policyName: null,
  currentLevel: 0,
  cycle: 0,
  nextEscalationAt: null,
  openedAt: r.openedAt,
  openedBy: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  acknowledgedVia: null,
  resolvedAt: null,
  expiredAt: null,
});

function build({
  teamIsManagedByCaller = false,
  readableSystems = ["s2"],
  policyAttachments = [] as Array<{
    targetKind: "system" | "group" | "team";
    targetId: string;
  }>,
}: {
  teamIsManagedByCaller?: boolean;
  readableSystems?: string[];
  policyAttachments?: Array<{
    targetKind: "system" | "group" | "team";
    targetId: string;
  }>;
} = {}) {
  const teamOperateAsked: Array<{
    userIds: string[];
    systemIds: string[] | null;
  }> = [];
  const calls = {
    setAttachment: [] as unknown[],
    createPolicy: [] as unknown[],
    acknowledge: [] as unknown[],
    openPage: [] as unknown[],
  };
  const pages = [pageRow("p1", "s1"), pageRow("p2", "s2")];
  const service = {
    listSchedulesByIds: async ({ ids }: { ids: string[] }) =>
      ids.map((id) => ({ id, providerId: "oncall.native" })),
    listLayers: async () => [],
    externalServiceSecretOfTarget: async () => null,
    listAttachmentsForPolicy: async () => policyAttachments,
    setAttachment: async (args: unknown) => {
      calls.setAttachment.push(args);
      return {
        id: "a",
        targetKind: "team",
        targetId: "t",
        scheduleId: "x",
        policyId: null,
        hasServiceSecret: false,
        externalPriority: null,
        externalEscalationTarget: null,
        createdAt: new Date(),
      };
    },
    createPolicy: async (args: unknown) => {
      calls.createPolicy.push(args);
      return { id: "new" };
    },
  };
  const directory = {
    targetName: async () => "Team",
    userNames: async ({ ids }: { ids: string[] }) =>
      new Map(ids.map((id) => [id, id])),
    systemNames: async ({ ids }: { ids: string[] }) =>
      new Map(ids.map((id) => [id, id])),
    groupMembership: async () => new Map([["g1", ["sg1", "sg2"]]]),
    systemIdsOfTeams: async () => ["st1"],
  };
  const systemAccess: SystemAccessResolver = {
    accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) =>
      hasGlobalAccess ? systemIds : systemIds.filter((id) => readableSystems.includes(id)),
  };
  const router = createOncallRouter({
    installedProblemKinds: async () => [],
    pageLinkReader: () => ({}) as never,
    service: service as never,
    resolver: {} as never,
    directory: directory as never,
    providers: {
      ids: () => ["oncall.native"],
      isBuiltin: (id: string) => id === "oncall.native",
      get: () => undefined,
    } as never,
    providerHandlers: {} as never,
    pagingSyncHandlers: {} as never,
    paging: {
      acknowledge: async (args: unknown) => {
        calls.acknowledge.push(args);
        return "done";
      },
      resolve: async () => "done",
      openPage: async (args: unknown) => {
        calls.openPage.push(args);
        return { kind: "opened", pageId: "new" };
      },
    } as never,
    pageStore: {
      getPage: async ({ id }: { id: string }) => pages.find((p) => p.id === id),
      pageSystemIds: async () => [...new Set(pages.map((p) => p.systemId))],
      listPages: async ({ systemIds }: { systemIds?: string[] }) =>
        pages.filter((p) => systemIds?.includes(p.systemId) ?? true),
      listEvents: async () => [],
      pageIdsNotifiedTo: async () => new Set<string>(),
    } as never,
    pageViews: {
      toPages: async ({ rows }: { rows: PageRow[] }) =>
        rows.map((r) => viewOf(r)),
      toDetail: async ({ row }: { row: PageRow }) => ({
        page: viewOf(row),
        events: [],
      }),
    } as never,
    systemAccess,
    secretNames: async () => [],
    usersWithOperate: async ({ userIds }: { userIds: string[] }) =>
      userIds.filter((id) => id !== "needs-team"),
    usersWithoutAlertChannel: async () => [],
    usersWithTeamOperate: async (args: {
      userIds: string[];
      systemIds: string[] | null;
    }) => {
      teamOperateAsked.push(args);
      return [];
    },
    teamAccess: {
      managesAnyTeam: async () => false,
      membership: async () => ({
        isManager: teamIsManagedByCaller,
        isMember: teamIsManagedByCaller,
        teamExists: true,
      }),
    },
  });
  return { router, calls, teamOperateAsked };
}

const scheduleEditorOf = (scheduleId: string) =>
  teamPrincipal({
    id: "editor",
    rules: [MANAGE, `oncall.${oncallAccess.schedule.read.id}`],
    grants: [
      {
        objectType: oncallResourceTypes.schedule,
        objectId: scheduleId,
        role: "editor",
      },
    ],
  });

describe("attaching a schedule to a team needs manage on the team too", () => {
  test("a schedule manager who does not manage the team is refused", async () => {
    const { router, calls } = build({ teamIsManagedByCaller: false });
    const error = await callRouterError({
      procedure: router.setTeamAttachment,
      input: { teamId: "t1", scheduleId: "mine", policyId: null },
      as: scheduleEditorOf("mine"),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(calls.setAttachment).toEqual([]);
  });

  test("the team's manager may, a team admin may, a service may", async () => {
    for (const as of [
      scheduleEditorOf("mine"),
      userPrincipal({ id: "admin", rules: ["*"] }),
    ]) {
      const { router, calls } = build({
        teamIsManagedByCaller:
          as.user?.type === "user" && as.user.id === "editor",
      });
      await callRouter({
        procedure: router.setTeamAttachment,
        input: { teamId: "t1", scheduleId: "mine", policyId: null },
        as,
      });
      expect(calls.setAttachment).toHaveLength(1);
    }
    const { router, calls } = build();
    await callRouter({
      procedure: router.setTeamAttachment,
      input: { teamId: "t1", scheduleId: "mine", policyId: null },
      as: servicePrincipal(),
    });
    expect(calls.setAttachment).toHaveLength(1);
  });

  test("a holder of the team admin rule may without managing the team itself", async () => {
    const { router, calls } = build({ teamIsManagedByCaller: false });
    await callRouter({
      procedure: router.setTeamAttachment,
      input: { teamId: "t1", scheduleId: "mine", policyId: null },
      as: teamPrincipal({
        id: "ta",
        rules: [MANAGE, authAccess.teams.manage.qualifiedId],
        grants: [
          {
            objectType: oncallResourceTypes.schedule,
            objectId: "mine",
            role: "editor",
          },
        ],
      }),
    });
    expect(calls.setAttachment).toHaveLength(1);
  });
});

describe("attaching to a system or group needs READ on the schedule", () => {
  const systemManager = (scheduleGrant?: { id: string }) =>
    teamPrincipal({
      id: "sm",
      rules: [],
      grants: [
        { objectType: "catalog.system", objectId: "sys-1", role: "editor" },
        ...(scheduleGrant
          ? [
              {
                objectType: oncallResourceTypes.schedule,
                objectId: scheduleGrant.id,
                role: "viewer" as const,
              },
            ]
          : []),
      ],
    });

  test("a system manager who cannot read the schedule is refused", async () => {
    const { router, calls } = build();
    const error = await callRouterError({
      procedure: router.setSystemAttachment,
      input: { systemId: "sys-1", scheduleId: "secret", policyId: null },
      as: systemManager({ id: "other" }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(calls.setAttachment).toEqual([]);
  });

  test("a system manager with a grant on the schedule may attach it", async () => {
    const { router, calls } = build();
    await callRouter({
      procedure: router.setSystemAttachment,
      input: { systemId: "sys-1", scheduleId: "visible", policyId: null },
      as: systemManager({ id: "visible" }),
    });
    expect(calls.setAttachment).toHaveLength(1);
  });

  test("a service attaches anything", async () => {
    const { router, calls } = build();
    await callRouter({
      procedure: router.setGroupAttachment,
      input: { groupId: "g", scheduleId: "secret", policyId: null },
      as: servicePrincipal(),
    });
    expect(calls.setAttachment).toHaveLength(1);
  });
});

describe("a policy may only name schedules the caller can read", () => {
  const level = (scheduleId: string) => ({
    timeoutMinutes: 5,
    targets: [{ kind: "schedule" as const, id: scheduleId }],
    callFlowId: null,
  });
  const policyEditor = (readable: string) =>
    teamPrincipal({
      id: "pe",
      rules: [],
      grants: [
        {
          objectType: oncallResourceTypes.schedule,
          objectId: readable,
          role: "viewer",
        },
      ],
      creates: [oncallResourceTypes.policy],
    });

  test("naming an unreadable schedule is refused, a readable one is not", async () => {
    const { router, calls } = build();
    const refused = await callRouterError({
      procedure: router.createPolicy,
      input: {
        name: "p",
        repeatCount: 0,
        levels: [level("hidden")],
        teamId: "team-1",
      },
      as: policyEditor("mine"),
    });
    expect(refused).toMatchObject({ code: "FORBIDDEN" });
    expect(calls.createPolicy).toEqual([]);
    await callRouter({
      procedure: router.createPolicy,
      input: {
        name: "p",
        repeatCount: 0,
        levels: [level("mine")],
        teamId: "team-1",
      },
      as: policyEditor("mine"),
    });
    expect(calls.createPolicy).toHaveLength(1);
  });

  test("naming a team the caller neither belongs to nor may read is refused", async () => {
    const { router } = build();
    const error = await callRouterError({
      procedure: router.createPolicy,
      input: {
        name: "p",
        repeatCount: 0,
        levels: [
          {
            timeoutMinutes: 5,
            targets: [{ kind: "team", id: "other-team" }],
            callFlowId: null,
          },
        ],
        teamId: "team-1",
      },
      as: policyEditor("mine"),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("a policy may only name users the caller may read", () => {
  const userLevel = {
    timeoutMinutes: 5,
    targets: [{ kind: "user" as const, id: "other-user" }],
    callFlowId: null,
  };
  const editor = (rules: string[]) =>
    teamPrincipal({
      id: "pe",
      rules,
      grants: [],
      creates: [oncallResourceTypes.policy],
    });
  const create = (as: ReturnType<typeof editor>) => {
    const { router, calls } = build();
    return {
      calls,
      run: () =>
        callRouter({
          procedure: router.createPolicy,
          input: {
            name: "p",
            repeatCount: 0,
            levels: [userLevel],
            teamId: "team-1",
          },
          as,
        }),
    };
  };

  test("a team-scoped editor without directory access is refused and nothing is saved", async () => {
    const { run, calls } = create(editor([]));
    await expect(run()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(calls.createPolicy).toEqual([]);
  });

  test("a users reader and a service may name any user", async () => {
    const reader = create(editor([authAccess.users.read.qualifiedId]));
    await reader.run();
    expect(reader.calls.createPolicy).toHaveLength(1);
    const { router, calls } = build();
    await callRouter({
      procedure: router.createPolicy,
      input: {
        name: "p",
        repeatCount: 0,
        levels: [userLevel],
        teamId: "team-1",
      },
      as: servicePrincipal(),
    });
    expect(calls.createPolicy).toHaveLength(1);
  });
});

describe("pages: who sees and answers what", () => {
  test("listing and reading return only pages of systems the caller can read", async () => {
    const { router } = build({ readableSystems: ["s2"] });
    const as = teamPrincipal({ id: "v", rules: [PAGE_READ] });
    const list = await callRouter({
      procedure: router.listPages,
      input: undefined,
      as,
    });
    expect(list.map((p) => p.id)).toEqual(["p2"]);
    expect(
      await callRouter({
        procedure: router.getPage,
        input: { pageId: "p1" },
        as,
      }),
    ).toBeNull();
    expect(
      await callRouter({
        procedure: router.getPage,
        input: { pageId: "p2" },
        as,
      }),
    ).not.toBeNull();
  });

  test("a caller without the page read rule gets nothing at all", async () => {
    const { router } = build();
    const error = await callRouterError({
      procedure: router.listPages,
      input: undefined,
      as: userPrincipal({ id: "nobody", rules: [] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });

  test("a service reads every page", async () => {
    const { router } = build({ readableSystems: [] });
    const list = await callRouter({
      procedure: router.listPages,
      input: undefined,
      as: servicePrincipal(),
    });
    expect(list).toHaveLength(2);
  });

  test("acknowledging needs the operate rule and read access to THAT system", async () => {
    const { router, calls } = build();
    const viewerOnly = teamPrincipal({
      id: "v",
      rules: [PAGE_OPERATE],
      grants: [
        { objectType: "catalog.system", objectId: "s2", role: "viewer" },
      ],
    });
    // Another system's page: refused before the handler.
    expect(
      await callRouterError({
        procedure: router.acknowledgePage,
        input: { systemId: "s1", pageId: "p1" },
        as: viewerOnly,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    expect(calls.acknowledge).toEqual([]);
    await callRouter({
      procedure: router.acknowledgePage,
      input: { systemId: "s2", pageId: "p2", via: "notification" },
      as: viewerOnly,
    });
    expect(calls.acknowledge).toEqual([
      { pageId: "p2", userId: "v", via: "notification" },
    ]);
  });

  test("the system in the request must be the page's system", async () => {
    const { router } = build();
    const as = teamPrincipal({
      id: "v",
      rules: [PAGE_OPERATE],
      grants: [
        { objectType: "catalog.system", objectId: "s2", role: "viewer" },
      ],
    });
    // Authorized on s2, but p1 belongs to s1: no way to ack it through s2.
    expect(
      await callRouterError({
        procedure: router.acknowledgePage,
        input: { systemId: "s2", pageId: "p1" },
        as,
      }),
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  test("only people acknowledge (not an application)", async () => {
    const { router } = build();
    const error = await callRouterError({
      procedure: router.acknowledgePage,
      input: { systemId: "s2", pageId: "p2" },
      as: servicePrincipal(),
    });
    expect(error).toBeDefined();
  });

  test("paging a system needs the operate rule and read on the system; a person opens a manual page, a service an automation page", async () => {
    const { router, calls } = build();
    expect(
      await callRouterError({
        procedure: router.pageSystem,
        input: { systemId: "s1" },
        as: teamPrincipal({ id: "x", rules: [PAGE_OPERATE], grants: [] }),
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    await callRouter({
      procedure: router.pageSystem,
      input: { systemId: "s2", message: "help" },
      as: teamPrincipal({
        id: "p",
        rules: [PAGE_OPERATE],
        grants: [
          { objectType: "catalog.system", objectId: "s2", role: "viewer" },
        ],
      }),
    });
    await callRouter({
      procedure: router.pageSystem,
      input: { systemId: "s2" },
      as: servicePrincipal(),
    });
    expect(calls.openPage).toMatchObject([
      {
        systemId: "s2",
        source: "manual",
        openedByUserId: "p",
        requirePolicy: false,
      },
      { systemId: "s2", source: "automation", openedByUserId: null },
    ]);
  });
});

// The rule ids this file relies on exist.
test("rules used by these tests exist", () => {
  expect(catalogAccess.system.read.qualifiedId).toBe("catalog.system.read");
  expect(oncallAccess.page.operate.qualifiedId).toBe("oncall.page.operate");
});

describe("policy warnings are judged against the systems the policy is attached to", () => {
  const manager = userPrincipal({ id: "admin", rules: ["*"] });
  const levels = [
    {
      timeoutMinutes: 5,
      targets: [{ kind: "user" as const, id: "needs-team" }],
      callFlowId: null,
    },
  ];

  test("a stored policy resolves its system, group and team attachments", async () => {
    const { router, teamOperateAsked } = build({
      policyAttachments: [
        { targetKind: "system", targetId: "s9" },
        { targetKind: "group", targetId: "g1" },
        { targetKind: "team", targetId: "t1" },
      ],
    });
    const warnings = await callRouter({
      procedure: router.previewPolicyWarnings,
      input: { levels, policyId: "pol-1" },
      as: manager,
    });
    expect(warnings.map((w: { userId: string }) => w.userId)).toEqual([
      "needs-team",
    ]);
    expect(teamOperateAsked).toHaveLength(1);
    expect(teamOperateAsked[0]?.userIds).toEqual(["needs-team"]);
    expect(teamOperateAsked[0]?.systemIds?.toSorted()).toEqual([
      "s9",
      "sg1",
      "sg2",
      "st1",
    ]);
  });

  test("a policy without attachments asks about a grant on any system", async () => {
    const { router, teamOperateAsked } = build();
    await callRouter({
      procedure: router.previewPolicyWarnings,
      input: { levels },
      as: manager,
    });
    expect(teamOperateAsked[0]?.systemIds).toBeNull();
  });
});
