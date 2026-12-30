/**
 * Behavioral authorization of the alert hand-off service key: naming a secret
 * on an attachment is USING it, so a team manager may not send an arbitrary
 * secret to an external alert API. The pure decision is pinned per principal
 * kind; the router tests below prove every attach handler calls it.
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
import { SECRET_USE_ACCESS_RULE_ID } from "@checkstack/secrets-common";
import type { AttachCaller } from "./attach-access";
import { createOncallRouter } from "./router";
import {
  decideServiceSecret,
  usableServiceSecrets,
} from "./service-secret-access";

const ALL = { kind: "all", except: [] } as const;
const NONE = { kind: "ids", ids: [] } as const;

const globalManager: AttachCaller = {
  kind: "user",
  userId: "g",
  accessRules: [oncallAccess.schedule.manage.qualifiedId],
};
const secretUser: AttachCaller = {
  kind: "user",
  userId: "s",
  accessRules: [SECRET_USE_ACCESS_RULE_ID],
};
const teamManager: AttachCaller = {
  kind: "user",
  userId: "t",
  accessRules: [],
};
const service: AttachCaller = { kind: "service" };
const anonymous: AttachCaller = { kind: "other" };

const decide = (
  caller: AttachCaller,
  extra: Partial<Parameters<typeof decideServiceSecret>[0]> = {},
) =>
  decideServiceSecret({
    caller,
    secretName: "prod-key",
    previousSecretName: null,
    secretReadScope: ALL,
    secretExists: true,
    ...extra,
  });

describe("decideServiceSecret", () => {
  test("a service, a global schedule manager and a secret-reference holder may", () => {
    for (const caller of [service, globalManager, secretUser]) {
      expect(decide(caller)).toEqual({ allowed: true });
    }
  });

  test("a team manager with only team grants may not (the exfiltration case)", () => {
    expect(decide(teamManager)).toEqual({
      allowed: false,
      reason: "forbidden",
    });
  });

  test("anonymous callers may not", () => {
    expect(decide(anonymous)).toEqual({ allowed: false, reason: "forbidden" });
  });

  test("a user with the use rule still needs the secret inside their read scope", () => {
    expect(decide(secretUser, { secretReadScope: NONE })).toEqual({
      allowed: false,
      reason: "unreadable",
    });
    expect(
      decide(secretUser, {
        secretReadScope: { kind: "all", except: ["prod-key"] },
      }),
    ).toEqual({ allowed: false, reason: "unreadable" });
  });

  test("a secret that does not exist is refused", () => {
    expect(decide(globalManager, { secretExists: false })).toEqual({
      allowed: false,
      reason: "unknown-secret",
    });
  });

  test("clearing the secret and keeping the stored one are always fine", () => {
    expect(decide(teamManager, { secretName: null })).toEqual({
      allowed: true,
    });
    expect(decide(teamManager, { previousSecretName: "prod-key" })).toEqual({
      allowed: true,
    });
  });

  test("the picker offers exactly what a save accepts", () => {
    const names = ["a", "b", "c"];
    const scope = { kind: "all", except: ["b"] } as const;
    expect(
      usableServiceSecrets({
        caller: globalManager,
        names,
        secretReadScope: scope,
      }),
    ).toEqual(["a", "c"]);
    expect(
      usableServiceSecrets({
        caller: teamManager,
        names,
        secretReadScope: ALL,
      }),
    ).toEqual([]);
    expect(
      usableServiceSecrets({ caller: service, names, secretReadScope: ALL }),
    ).toEqual(names);
  });
});

function build({
  providerCanAlert = true,
}: { providerCanAlert?: boolean } = {}) {
  const saved: Array<{ externalServiceSecret?: string | null }> = [];
  const router = createOncallRouter({
    installedProblemKinds: async () => [],
    pageLinkReader: () => ({}) as never,
    service: {
      listSchedulesByIds: async ({ ids }: { ids: string[] }) =>
        ids.map((id) => ({ id, providerId: "goalert" })),
      getScheduleRow: async ({ id }: { id: string }) => ({
        id,
        providerId: providerCanAlert
          ? "oncall-goalert.goalert"
          : "oncall.native",
      }),
      externalServiceSecretOfTarget: async () => null,
      setAttachment: async (args: {
        externalServiceSecret?: string | null;
      }) => {
        saved.push(args);
        return {
          id: "a",
          targetKind: "system",
          targetId: "s1",
          scheduleId: "x",
          policyId: null,
          hasServiceSecret: false,
          externalPriority: null,
          externalEscalationTarget: null,
          createdAt: new Date(),
        };
      },
    } as never,
    resolver: {} as never,
    directory: { targetName: async () => "T" } as never,
    providers: {
      ids: () => ["oncall-goalert.goalert"],
      isBuiltin: (id: string) => id === "oncall.native",
      get: (id: string) =>
        id === "oncall-goalert.goalert"
          ? {
              kind: "external",
              capabilities: { shifts: true, alerts: providerCanAlert },
            }
          : { kind: "builtin", capabilities: { shifts: true, alerts: false } },
    } as never,
    providerHandlers: {} as never,
    pagingSyncHandlers: {} as never,
    paging: {} as never,
    pageStore: {} as never,
    pageViews: {} as never,
    systemAccess: { accessibleSystemIds: async ({ systemIds }) => systemIds },
    secretNames: async () => ["prod-key", "other-key"],
    usersWithOperate: async ({ userIds }: { userIds: string[] }) => userIds,
    usersWithTeamOperate: async () => [],
    usersWithoutAlertChannel: async () => [],
    teamAccess: {
      managesAnyTeam: async () => false,
      membership: async () => ({
        isManager: true,
        isMember: true,
        teamExists: true,
      }),
    },
    onSystemChanged: async () => {},
  });
  return { router, saved };
}

/** A team-scoped schedule editor: schedule grant + system manage, no global rule. */
const teamEditor = teamPrincipal({
  id: "editor",
  rules: [],
  grants: [
    {
      objectType: oncallResourceTypes.schedule,
      objectId: "sch",
      role: "editor",
    },
    { objectType: "catalog.system", objectId: "s1", role: "editor" },
  ],
});

const input = (secret: string | null) => ({
  systemId: "s1",
  scheduleId: "sch",
  policyId: null,
  externalServiceSecret: secret,
});

describe("setSystemAttachment: the service key secret", () => {
  test("REGRESSION: a team manager naming a secret they may not use is rejected and nothing is saved", async () => {
    const { router, saved } = build();
    const error = await callRouterError({
      procedure: router.setSystemAttachment,
      input: input("prod-key"),
      as: teamEditor,
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(saved).toEqual([]);
  });

  test("the same team manager may attach without a secret", async () => {
    const { router, saved } = build();
    await callRouter({
      procedure: router.setSystemAttachment,
      input: input(null),
      as: teamEditor,
    });
    expect(saved).toHaveLength(1);
  });

  test("a global admin and a service may name an existing readable secret", async () => {
    for (const as of [
      userPrincipal({ id: "admin", rules: ["*"] }),
      servicePrincipal(),
    ]) {
      const { router, saved } = build();
      await callRouter({
        procedure: router.setSystemAttachment,
        input: input("prod-key"),
        as,
      });
      expect(saved).toEqual([
        expect.objectContaining({ externalServiceSecret: "prod-key" }),
      ]);
    }
  });

  test("an unknown secret is a 400 even for an admin", async () => {
    const { router, saved } = build();
    const error = await callRouterError({
      procedure: router.setSystemAttachment,
      input: input("missing"),
      as: userPrincipal({ id: "admin", rules: ["*"] }),
    });
    expect(error).toMatchObject({ code: "BAD_REQUEST" });
    expect(saved).toEqual([]);
  });

  test("a schedule whose provider cannot raise alerts takes no secret", async () => {
    const { router, saved } = build({ providerCanAlert: false });
    const error = await callRouterError({
      procedure: router.setSystemAttachment,
      input: input("prod-key"),
      as: userPrincipal({ id: "admin", rules: ["*"] }),
    });
    expect(error).toMatchObject({ code: "BAD_REQUEST" });
    expect(saved).toEqual([]);
  });

  test("group and team attachments enforce the same rule", async () => {
    const { router, saved } = build();
    const group = await callRouterError({
      procedure: router.setGroupAttachment,
      input: {
        groupId: "g1",
        scheduleId: "sch",
        policyId: null,
        externalServiceSecret: "prod-key",
      },
      as: teamEditor,
    });
    const team = await callRouterError({
      procedure: router.setTeamAttachment,
      input: {
        teamId: "t1",
        scheduleId: "sch",
        policyId: null,
        externalServiceSecret: "prod-key",
      },
      as: teamEditor,
    });
    expect(group).toMatchObject({ code: "FORBIDDEN" });
    expect(team).toMatchObject({ code: "FORBIDDEN" });
    expect(saved).toEqual([]);
  });
});

describe("listUsableServiceSecrets", () => {
  test("a team manager sees nothing, an admin and a service see the existing names", async () => {
    const { router } = build();
    expect(
      await callRouter({
        procedure: router.listUsableServiceSecrets,
        input: undefined,
        as: teamEditor,
      }),
    ).toEqual([]);
    for (const as of [
      userPrincipal({ id: "admin", rules: ["*"] }),
      servicePrincipal(),
    ]) {
      expect(
        await callRouter({
          procedure: router.listUsableServiceSecrets,
          input: undefined,
          as,
        }),
      ).toEqual(["prod-key", "other-key"]);
    }
  });
});
