import { describe, expect, test } from "bun:test";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import { callRouter, userPrincipal } from "@checkstack/test-utils-backend";
import { oncallResourceTypes } from "@checkstack/oncall-common";
import { emitAttachmentsChanged, emitUserRemoved } from "./lifecycle";
import { createOncallRouter } from "./router";

interface Emitted {
  hook: string;
  payload: Record<string, unknown>;
}

/** The transaction handle the fake service hands to its `onWritten` hooks. */
const TX = { execute: async () => undefined };

/** The `onWritten` hook of a fake service write, run with the fake `TX`. */
type Written<R> = { onWritten?: (input: { tx: never; result: R }) => Promise<void> };

function spy() {
  const emitted: Emitted[] = [];
  /** The `tx` each emission was recorded through, in order. */
  const txs: unknown[] = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: Record<string, unknown>;
    tx?: unknown;
  }) => {
    emitted.push({ hook: hook.id, payload });
    txs.push(tx);
  }) as unknown as EmitHookFn;
  return { emitted, txs, emitHook };
}

const admin = userPrincipal({ id: "admin", rules: ["*"] });
const SCHEDULE = oncallResourceTypes.schedule;
const POLICY = oncallResourceTypes.policy;

function build({
  failWrites = false,
  deleteResult = { deleted: true, affectedPolicyIds: ["p9"] },
  removed = [{ scheduleId: "s1", policyId: "p1" }],
  usersWithoutAlertChannel = async () => [],
}: {
  usersWithoutAlertChannel?: (args: { userIds: string[] }) => Promise<string[]>;
  failWrites?: boolean;
  deleteResult?: { deleted: boolean; affectedPolicyIds: string[] };
  removed?: Array<{ scheduleId: string; policyId: string | null }>;
} = {}) {
  const fail = async () => {
    throw new Error("db down");
  };
  const attachment = {
    id: "a",
    targetKind: "system",
    targetId: "sys",
    scheduleId: "s2",
    policyId: "p2",
    hasServiceSecret: false,
    externalPriority: null,
    externalEscalationTarget: null,
    createdAt: new Date(),
  };
  const service = {
    getScheduleRow: async ({ id }: { id: string }) => ({
      id,
      providerId: "oncall.native",
      externalScheduleId: null,
    }),
    listSchedulesByIds: async ({ ids }: { ids: string[] }) =>
      ids.map((id) => ({ id, providerId: "oncall.native" })),
    createSchedule: failWrites
      ? fail
      : async ({ onWritten }: Written<{ id: string }>) => {
          await onWritten?.({ tx: TX as never, result: { id: "s1" } });
          return { id: "s1" };
        },
    updateSchedule: failWrites
      ? fail
      : async ({ onWritten }: Written<{ id: string }>) => {
          await onWritten?.({ tx: TX as never, result: { id: "s1" } });
          return { id: "s1" };
        },
    deleteScheduleDetailed: failWrites
      ? fail
      : async ({ onWritten }: Written<{ affectedPolicyIds: string[] }>) => {
          if (deleteResult.deleted) {
            await onWritten?.({
              tx: TX as never,
              result: { affectedPolicyIds: deleteResult.affectedPolicyIds },
            });
          }
          return deleteResult;
        },
    addOverride: failWrites
      ? fail
      : async ({ onWritten }: Written<unknown>) => {
          const override = {
            id: "o1",
            scheduleId: "s1",
            userId: "u1",
            start: new Date("2026-01-01T00:00:00Z"),
            end: new Date("2026-01-02T00:00:00Z"),
            createdAt: new Date(),
          };
          await onWritten?.({ tx: TX as never, result: override });
          return override;
        },
    removeOverride: async ({ onWritten }: Written<unknown>) => {
      if (failWrites) return false;
      await onWritten?.({ tx: TX as never, result: { overrideId: "o1" } });
      return true;
    },
    createPolicy: failWrites
      ? fail
      : async ({ onWritten }: Written<{ id: string }>) => {
          await onWritten?.({ tx: TX as never, result: { id: "p1" } });
          return { id: "p1" };
        },
    updatePolicy: failWrites
      ? fail
      : async ({ onWritten }: Written<{ id: string }>) => {
          await onWritten?.({ tx: TX as never, result: { id: "p1" } });
          return { id: "p1" };
        },
    getPolicy: async () => ({ levels: [] }),
    deletePolicy: async ({ onWritten }: Written<{ id: string }>) => {
      if (failWrites) return false;
      await onWritten?.({ tx: TX as never, result: { id: "p1" } });
      return true;
    },
    setAttachment: failWrites
      ? fail
      : async ({ onWritten }: Written<unknown>) => {
          const result = {
            ...attachment,
            replaced: { scheduleId: "old", policyId: null },
          };
          await onWritten?.({ tx: TX as never, result });
          return result;
        },
    removeAttachment: async ({ onWritten }: Written<unknown>) => {
      if (failWrites) return [];
      if (removed.length > 0) await onWritten?.({ tx: TX as never, result: removed });
      return removed;
    },
    policyAlertFilters: async () =>
      new Map([["p1", { minSeverity: "info", problemKindIds: ["gone.kind"] }]]),
    listAttachmentsForPolicy: async () => [],
    listAttachmentsForTargets: async () => [],
    externalServiceSecretOfTarget: async () => null,
  };
  return createOncallRouter({
    installedProblemKinds: async () => ["slo.breach"],
    pageLinkReader: () => ({}) as never,
    service: service as never,
    resolver: {} as never,
    directory: {
      targetName: async () => "x",
      userNames: async ({ ids }: { ids: string[] }) => new Map(ids.map((i) => [i, i])),
    } as never,
    providers: {
      ids: () => ["oncall.native"],
      isBuiltin: (id: string) => id === "oncall.native",
      get: () => ({
        kind: "builtin",
        capabilities: { shifts: true },
        definition: { label: "Native" },
      }),
    } as never,
    providerHandlers: {} as never,
    pagingSyncHandlers: {} as never,
    paging: {} as never,
    pageStore: {} as never,
    pageViews: {} as never,
    systemAccess: { accessibleSystemIds: async ({ systemIds }) => systemIds },
    secretNames: async () => [],
    usersWithOperate: async ({ userIds }: { userIds: string[] }) => userIds,
    usersWithTeamOperate: async () => [],
    usersWithoutAlertChannel,
    teamAccess: {
      managesAnyTeam: async () => true,
      membership: async () => ({ isManager: true, isMember: true, teamExists: true }),
    },
  });
}

const lifecycle = (emitted: Emitted[]) =>
  emitted.filter((e) => e.hook.startsWith("core.resource."));

describe("schedule lifecycle emission", () => {
  test("createSchedule emits created with the new id, through the write's tx", async () => {
    const { emitted, txs, emitHook } = spy();
    await callRouter({
      procedure: build().createSchedule,
      input: { name: "Primary", timeZone: "UTC", layers: [] },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([
      { hook: coreHooks.resourceCreated.id, payload: { resourceType: SCHEDULE, ids: ["s1"] } },
    ]);
    expect(txs).toEqual([TX]);
  });

  test("updateSchedule emits updated with the fields the caller set", async () => {
    const { emitted, emitHook } = spy();
    await callRouter({
      procedure: build().updateSchedule,
      input: { id: "s1", name: "Renamed", timeZone: "Europe/Berlin" },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated.id,
        payload: { resourceType: SCHEDULE, ids: ["s1"], changedFields: ["name", "timeZone"] },
      },
    ]);
  });

  test("deleteSchedule emits deleted, and updated for the policies that named it, both through the tx", async () => {
    const { emitted, txs, emitHook } = spy();
    await callRouter({
      procedure: build().deleteSchedule,
      input: { id: "s1" },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([
      { hook: coreHooks.resourceDeleted.id, payload: { resourceType: SCHEDULE, ids: ["s1"] } },
      {
        hook: coreHooks.resourceUpdated.id,
        payload: { resourceType: POLICY, ids: ["p9"], changedFields: ["levels"] },
      },
    ]);
    expect(txs).toEqual([TX, TX]);
  });

  test("deleting a missing schedule emits nothing", async () => {
    const { emitted, emitHook } = spy();
    await callRouter({
      procedure: build({ deleteResult: { deleted: false, affectedPolicyIds: [] } }).deleteSchedule,
      input: { id: "gone" },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([]);
  });

  test("addOverride and removeOverride emit updated [overrides]; a missing override emits nothing", async () => {
    const { emitted, txs, emitHook } = spy();
    const router = build();
    await callRouter({
      procedure: router.addOverride,
      input: {
        scheduleId: "s1",
        userId: "u1",
        start: new Date("2026-01-01T00:00:00Z"),
        end: new Date("2026-01-02T00:00:00Z"),
      },
      as: admin,
      context: { emitHook },
    });
    await callRouter({
      procedure: router.removeOverride,
      input: { scheduleId: "s1", overrideId: "o1" },
      as: admin,
      context: { emitHook },
    });
    expect(lifecycle(emitted).map((e) => e.payload)).toEqual([
      { resourceType: SCHEDULE, ids: ["s1"], changedFields: ["overrides"] },
      { resourceType: SCHEDULE, ids: ["s1"], changedFields: ["overrides"] },
    ]);
    expect(txs).toEqual([TX, TX]);
    const none = spy();
    await callRouter({
      procedure: build({ failWrites: true }).removeOverride,
      input: { scheduleId: "s1", overrideId: "o1" },
      as: admin,
      context: { emitHook: none.emitHook },
    });
    expect(none.emitted).toEqual([]);
  });

  test("a failing write emits nothing", async () => {
    const { emitted, emitHook } = spy();
    const router = build({ failWrites: true });
    await expect(
      callRouter({
        procedure: router.createSchedule,
        input: { name: "x", timeZone: "UTC", layers: [] },
        as: admin,
        context: { emitHook },
      }),
    ).rejects.toThrow();
    await expect(
      callRouter({
        procedure: router.deleteSchedule,
        input: { id: "s1" },
        as: admin,
        context: { emitHook },
      }),
    ).rejects.toThrow();
    expect(emitted).toEqual([]);
  });
});

describe("policy lifecycle emission", () => {
  test("create, update and delete emit created, updated, deleted, each through the write's tx", async () => {
    const { emitted, txs, emitHook } = spy();
    const router = build();
    const levels = [{ timeoutMinutes: 5, targets: [{ kind: "user" as const, id: "u1" }] }];
    await callRouter({
      procedure: router.createPolicy,
      input: { name: "P", levels },
      as: admin,
      context: { emitHook },
    }).catch(() => {});
    await callRouter({
      procedure: router.updatePolicy,
      input: { id: "p1", name: "P2", repeatCount: 2 },
      as: admin,
      context: { emitHook },
    }).catch(() => {});
    await callRouter({
      procedure: router.deletePolicy,
      input: { id: "p1" },
      as: admin,
      context: { emitHook },
    });
    expect(emitted.map((e) => [e.hook, e.payload])).toEqual([
      [coreHooks.resourceCreated.id, { resourceType: POLICY, ids: ["p1"] }],
      [
        coreHooks.resourceUpdated.id,
        { resourceType: POLICY, ids: ["p1"], changedFields: ["name", "repeatCount"] },
      ],
      [coreHooks.resourceDeleted.id, { resourceType: POLICY, ids: ["p1"] }],
    ]);
    expect(txs).toEqual([TX, TX, TX]);
  });

  test("deleting a missing policy emits nothing", async () => {
    const { emitted, emitHook } = spy();
    await callRouter({
      procedure: build({ failWrites: true }).deletePolicy,
      input: { id: "p1" },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([]);
  });
});

describe("attachments are an update of the linked schedule and policy", () => {
  test("setSystemAttachment announces the new and the replaced link through the tx", async () => {
    const { emitted, txs, emitHook } = spy();
    await callRouter({
      procedure: build().setSystemAttachment,
      input: { systemId: "sys", scheduleId: "s2", policyId: "p2" },
      as: admin,
      context: { emitHook },
    });
    expect(lifecycle(emitted).map((e) => e.payload)).toEqual([
      { resourceType: SCHEDULE, ids: ["s2", "old"], changedFields: ["attachments"] },
      { resourceType: POLICY, ids: ["p2"], changedFields: ["attachments"] },
    ]);
    expect(txs).toEqual([TX, TX]);
  });

  test("removeSystemAttachment announces what was linked; nothing removed emits nothing", async () => {
    const { emitted, emitHook } = spy();
    await callRouter({
      procedure: build().removeSystemAttachment,
      input: { systemId: "sys" },
      as: admin,
      context: { emitHook },
    });
    expect(lifecycle(emitted).map((e) => e.payload)).toEqual([
      { resourceType: SCHEDULE, ids: ["s1"], changedFields: ["attachments"] },
      { resourceType: POLICY, ids: ["p1"], changedFields: ["attachments"] },
    ]);
    const none = spy();
    await callRouter({
      procedure: build({ removed: [] }).removeGroupAttachment,
      input: { groupId: "g" },
      as: admin,
      context: { emitHook: none.emitHook },
    });
    expect(none.emitted).toEqual([]);
  });
});

describe("cleanup helpers", () => {
  test("emitAttachmentsChanged skips undefined links and policy-less attachments", async () => {
    const { emitted, emitHook } = spy();
    await emitAttachmentsChanged({
      emitHook,
      links: [undefined, { scheduleId: "s1", policyId: null }],
      tx: TX,
    });
    expect(emitted.map((e) => e.payload)).toEqual([
      { resourceType: SCHEDULE, ids: ["s1"], changedFields: ["attachments"] },
    ]);
  });

  test("emitUserRemoved announces schedules and policies the user left", async () => {
    const { emitted, emitHook } = spy();
    await emitUserRemoved({ emitHook, scheduleIds: ["s1"], policyIds: ["p1"], tx: TX });
    expect(emitted.map((e) => e.payload)).toEqual([
      { resourceType: SCHEDULE, ids: ["s1"], changedFields: ["layers", "overrides"] },
      { resourceType: POLICY, ids: ["p1"], changedFields: ["levels"] },
    ]);
    const none = spy();
    await emitUserRemoved({ emitHook: none.emitHook, scheduleIds: [], policyIds: [], tx: TX });
    expect(none.emitted).toEqual([]);
  });
});

describe("the problem kinds of a policy", () => {
  const levels = [
    { timeoutMinutes: 5, targets: [{ kind: "user" as const, id: "u1" }], callFlowId: null },
  ];
  const context = () => ({ emitHook: spy().emitHook });

  test("refuses a kind nothing provides, and accepts an installed one", async () => {
    const router = build();
    await expect(
      callRouter({
        procedure: router.createPolicy,
        input: { name: "P", levels, problemKindIds: ["nope.kind"] },
        as: admin,
        context: context(),
      }),
    ).rejects.toThrow("Unknown problem kind: nope.kind");
    await callRouter({
      procedure: router.createPolicy,
      input: { name: "P", levels, problemKindIds: ["slo.breach"] },
      as: admin,
      context: context(),
    });
  });

  test("keeps a stored kind whose plugin is gone on update", async () => {
    await callRouter({
      procedure: build().updatePolicy,
      input: { id: "p1", problemKindIds: ["gone.kind", "slo.breach"] },
      as: admin,
      context: context(),
    });
    await expect(
      callRouter({
        procedure: build().updatePolicy,
        input: { id: "p1", problemKindIds: ["other.kind"] },
        as: admin,
        context: context(),
      }),
    ).rejects.toThrow("Unknown problem kind");
  });
});

describe("the people check of a policy", () => {
  const down = async () => {
    throw new Error("notifications are down");
  };
  const levels = [
    { timeoutMinutes: 5, targets: [{ kind: "user" as const, id: "u1" }], callFlowId: null },
  ];

  test("a check that fails never reports a stored policy as failed", async () => {
    const router = build({ usersWithoutAlertChannel: down });
    const { emitHook } = spy();
    expect(
      await callRouter({
        procedure: router.createPolicy,
        input: { name: "P", repeatCount: 0, levels },
        as: admin,
        context: { emitHook },
      }),
    ).toEqual({ id: "p1", warnings: [] });
    expect(
      await callRouter({
        procedure: router.updatePolicy,
        input: { id: "p1", levels },
        as: admin,
        context: { emitHook },
      }),
    ).toMatchObject({ warnings: [] });
  });

  test("the preview still reports the failure, and a rotation is checked the same way", async () => {
    await expect(
      callRouter({
        procedure: build({ usersWithoutAlertChannel: down }).previewPolicyWarnings,
        input: { levels },
        as: admin,
      }),
    ).rejects.toThrow();
    expect(
      await callRouter({
        procedure: build({
          usersWithoutAlertChannel: async ({ userIds }) =>
            userIds.filter((id) => id === "u2"),
        }).previewScheduleWarnings,
        input: { userIds: ["u1", "u2", "u2"] },
        as: admin,
      }),
    ).toMatchObject([{ kind: "no-alert-channel", userId: "u2", name: "u2" }]);
  });
});
