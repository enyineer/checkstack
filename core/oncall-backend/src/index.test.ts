import { describe, expect, it, spyOn } from "bun:test";
import { coreServices } from "@checkstack/backend-api";
import {
  callRouterError,
  createTestPlugin,
  provideService,
  teamPrincipal,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import {
  oncallAccess,
  oncallContract,
  oncallResourceTypes,
} from "@checkstack/oncall-common";
import oncallBackend from "./index";
import { PagingService } from "./paging-service";
import type { createOncallRouter } from "./router";

const READ = oncallAccess.schedule.read.id;
const MANAGE = oncallAccess.schedule.manage.id;

/** A cache that never hits: every read goes to the loader. */
const noCache = provideService(coreServices.cacheManager, {
  getProvider: () => ({
    get: async () => undefined,
    set: async () => {},
    delete: async () => {},
    deleteByPrefix: async () => 0,
    has: async () => false,
  }),
} as never);

async function setup() {
  const t = createTestPlugin({ plugin: oncallBackend, services: [noCache] });
  await t.init();
  return { t, router: t.routerAt<ReturnType<typeof createOncallRouter>>() };
}

describe("oncall backend registration", () => {
  it("registers its router for the contract, both resources and the capabilities", async () => {
    const { t } = await setup();
    expect(t.routers.map((r) => r.contract)).toEqual([oncallContract]);
    expect(t.resources.map((r) => r.resource.type).toSorted()).toEqual(
      [oncallResourceTypes.policy, oncallResourceTypes.schedule].toSorted(),
    );
  });
});

describe("oncall backend start", () => {
  it("arms the timers again, and starts even when that fails", async () => {
    const rearm = spyOn(PagingService.prototype, "rearmTimers").mockRejectedValue(
      new Error("queue is away"),
    );
    try {
      const { t } = await setup();
      await t.afterPluginsReady();
      expect(rearm).toHaveBeenCalledWith({ limit: 1000 });
    } finally {
      rearm.mockRestore();
    }
  });
});

describe("oncall backend authorization", () => {
  it("refuses a signed-in user who holds no rule on every read and write", async () => {
    const { router } = await setup();
    const nobody = userPrincipal({ id: "nobody", rules: [] });
    const calls = [
      () =>
        callRouterError({
          procedure: router.listSchedules,
          input: {},
          as: nobody,
        }),
      () =>
        callRouterError({
          procedure: router.getSchedule,
          input: { id: "s1" },
          as: nobody,
        }),
      () =>
        callRouterError({
          procedure: router.listPolicies,
          input: {},
          as: nobody,
        }),
      () =>
        callRouterError({
          procedure: router.deleteSchedule,
          input: { id: "s1" },
          as: nobody,
        }),
      () =>
        callRouterError({
          procedure: router.whoIsOnCallForTeam,
          input: { teamId: "t1" },
          as: nobody,
        }),
    ];
    for (const call of calls) {
      expect(await call()).toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("a reader cannot write", async () => {
    const { router } = await setup();
    const reader = userPrincipal({ id: "reader", rules: [`oncall.${READ}`] });
    expect(
      await callRouterError({
        procedure: router.createSchedule,
        input: { name: "x", timeZone: "UTC", layers: [] },
        as: reader,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    expect(
      await callRouterError({
        procedure: router.addOverride,
        input: {
          scheduleId: "s1",
          userId: "u1",
          start: new Date("2026-01-01T00:00:00Z"),
          end: new Date("2026-01-02T00:00:00Z"),
        },
        as: reader,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });

  it("a grant on one schedule does not open another schedule's write", async () => {
    const { router } = await setup();
    const editor = teamPrincipal({
      id: "editor",
      grants: [
        {
          objectType: oncallResourceTypes.schedule,
          objectId: "mine",
          role: "editor",
        },
      ],
    });
    expect(
      await callRouterError({
        procedure: router.deleteSchedule,
        input: { id: "someone-elses" },
        as: editor,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    expect(
      await callRouterError({
        procedure: router.removeOverride,
        input: { scheduleId: "someone-elses", overrideId: "o1" },
        as: editor,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });

  it("a grant on THIS schedule opens its writes (the team-scoped path)", async () => {
    const { router } = await setup();
    const editor = teamPrincipal({
      id: "editor",
      grants: [
        {
          objectType: oncallResourceTypes.schedule,
          objectId: "mine",
          role: "editor",
        },
      ],
    });
    const error = await callRouterError({
      procedure: router.removeOverride,
      input: { scheduleId: "mine", overrideId: "o1" },
      as: editor,
    });
    // Whatever the handler does next, authorization let the call through.
    expect((error as { code?: string } | undefined)?.code).not.toBe(
      "FORBIDDEN",
    );
  });

  it("who is on call for a system needs read on THAT system", async () => {
    const { router } = await setup();
    const viewer = teamPrincipal({
      id: "viewer",
      rules: [`oncall.${READ}`],
      grants: [
        { objectType: "catalog.system", objectId: "sys-1", role: "viewer" },
      ],
    });
    const other = await callRouterError({
      procedure: router.whoIsOnCallForSystem,
      input: { systemId: "sys-2" },
      as: viewer,
    });
    expect(other).toMatchObject({ code: "FORBIDDEN" });
  });

  it("attaching to a system needs MANAGE on that system, not just on a schedule", async () => {
    const { router } = await setup();
    const viewerOfSystem = teamPrincipal({
      id: "v",
      rules: [`oncall.${MANAGE}`],
      grants: [
        { objectType: "catalog.system", objectId: "sys-1", role: "viewer" },
      ],
    });
    expect(
      await callRouterError({
        procedure: router.setSystemAttachment,
        input: { systemId: "sys-1", scheduleId: "s1", policyId: null },
        as: viewerOfSystem,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });
});
