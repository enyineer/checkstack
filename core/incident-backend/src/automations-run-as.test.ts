/**
 * An automation changes incidents as its service account: with the account's
 * access, and with the same follow-up (caches, open pages, followers) as a
 * person's change.
 */
import { describe, expect, it, mock } from "bun:test";
import type { RunAsAccess } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { INCIDENT_UPDATED, type IncidentStatus } from "@checkstack/incident-common";
import {
  createMockLogger,
  createMockSignalService,
  stubRpcClient,
} from "@checkstack/test-utils-backend";
import { createIncidentAftermath, timelineVerb } from "./aftermath";
import { createIncidentActions } from "./automations";
import type { IncidentService } from "./service";

const incident = (over: { id?: string; status?: IncidentStatus } = {}) => ({
  id: "inc-1",
  number: 1,
  title: "Checkout is down",
  status: "investigating" as IncidentStatus,
  severity: "critical" as const,
  suppressNotifications: false,
  systemIds: ["sys-1"],
  updates: [],
  links: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

function setup({
  existing = incident(),
  reused = false,
  brokenCache = false,
}: {
  existing?: ReturnType<typeof incident>;
  reused?: boolean;
  brokenCache?: boolean;
} = {}) {
  let status = existing.status;
  const createIncident = mock(async () => incident());
  const createIncidentDedupedForSystem = mock(async () => ({
    incident: existing,
    reused,
  }));
  const resolveIncident = mock(async () => {
    status = "resolved";
    return { incident: incident({ status }), resolved: true };
  });
  const addUpdate = mock(async (input: { statusChange?: IncidentStatus }) => {
    status = input.statusChange ?? status;
    return { id: "upd-1" };
  });
  const getIncident = mock(async () => incident({ status }));
  const service = {
    createIncident,
    createIncidentDedupedForSystem,
    resolveIncident,
    addUpdate,
    getIncident,
    findActiveIncidentForSystem: async () => (reused ? existing : undefined),
  } as unknown as IncidentService;
  const notifyFollowers = mock(async (_input: { title: string; body: string }) => ({}));
  const upsertNotificationResource = mock(async () => ({}));
  const invalidateForMutation = mock(async (_input: { incidentId: string; systemIds: readonly string[] }) => {
    if (brokenCache) throw new Error("cache is down");
  });
  const signalService = createMockSignalService();
  const actions = createIncidentActions({
    service,
    aftermath: createIncidentAftermath({
      signalService,
      catalogClient: { getSystem: async () => ({ name: "Checkout" }) } as never,
      notificationClient: { notifyFollowers, upsertNotificationResource } as never,
      authClient: { listPrivateObjectIds: async () => [] } as never,
      logger: createMockLogger(),
      cache: { invalidateForMutation },
    }),
  });
  const context = (runAsAccess: RunAsAccess | undefined) => ({
    consumedArtifacts: {},
    scope: { trigger: {}, artifacts: {}, vars: {} } as never,
    runId: "run-1",
    automationId: "auto-1",
    contextKey: null,
    logger: createMockLogger(),
    getService: async <T,>(): Promise<T> => {
      throw new Error("not used");
    },
    rpcClient: stubRpcClient({
      forPlugin: () => ({ getSystem: async () => ({ id: "sys-1" }) }),
    }),
    runAsAccess,
  });
  const run = (
    id: string,
    config: Record<string, unknown>,
    runAsAccess: RunAsAccess | undefined,
  ) => {
    const action = actions.find((candidate) => candidate.id === id)!;
    const parsed = action.config.schema.parse(config) as never;
    return {
      execute: () => action.execute({ ...context(runAsAccess), config: parsed }),
      dryRun: () => action.dryRun!({ ...context(runAsAccess), config: parsed }),
    };
  };
  const writes = [createIncident, resolveIncident, addUpdate];
  return {
    run,
    writes,
    getIncident,
    createIncidentDedupedForSystem,
    notifyFollowers,
    upsertNotificationResource,
    invalidateForMutation,
    signalService,
  };
}

const CREATE = { title: "Checkout is down", severity: "critical", systemIds: ["sys-1"] };
const STEPS: [string, Record<string, unknown>][] = [
  ["create", CREATE],
  ["resolve", { incidentId: "inc-1" }],
  ["add_update", { incidentId: "inc-1", message: "Looking" }],
  ["update_status", { incidentId: "inc-1", status: "monitoring" }],
];

describe("incident steps are held to the service account's access", () => {
  const allowed: Record<string, RunAsAccess> = {
    "the rule": fakeRunAsAccess({ accessRules: ["incident.incident.operate"] }),
    "team roles": fakeRunAsAccess({
      accessRules: [],
      roles: {
        "catalog.system:sys-1": "operate",
        "incident.incident:inc-1": "operate",
      },
    }),
  };
  const refused: Record<string, RunAsAccess | undefined> = {
    "no access": fakeRunAsAccess({ accessRules: [] }),
    "read access": fakeRunAsAccess({
      accessRules: ["incident.incident.read", "catalog.system.read"],
      roles: { "catalog.system:sys-1": "read", "incident.incident:inc-1": "read" },
    }),
    "a role on something else": fakeRunAsAccess({
      accessRules: [],
      roles: { "catalog.system:sys-2": "manage", "incident.incident:inc-2": "manage" },
    }),
    "the rule, but the object is private": fakeRunAsAccess({
      privateObjects: ["catalog.system:sys-1", "incident.incident:inc-1"],
    }),
    "no service account": undefined,
  };

  for (const [step, config] of STEPS) {
    for (const [name, access] of Object.entries(allowed)) {
      it(`${step} runs with ${name}`, async () => {
        const world = setup();
        expect((await world.run(step, config, access).dryRun()).ok).toBe(true);
        expect((await world.run(step, config, access).execute()).ok).toBe(true);
      });
    }
    for (const [name, access] of Object.entries(refused)) {
      it(`${step} is refused with ${name}, before anything is read or written`, async () => {
        const world = setup();
        for (const result of [
          await world.run(step, config, access).dryRun(),
          await world.run(step, config, access).execute(),
        ]) {
          expect(result.ok).toBe(false);
          expect(String(result.error)).not.toContain("Checkout");
        }
        for (const write of world.writes) expect(write).not.toHaveBeenCalled();
        expect(world.getIncident).not.toHaveBeenCalled();
        expect(world.notifyFollowers).not.toHaveBeenCalled();
      });
    }
  }

  it("needs every system of a new incident", async () => {
    const world = setup();
    const access = fakeRunAsAccess({
      accessRules: [],
      roles: { "catalog.system:sys-1": "manage" },
    });
    const result = await world
      .run("create", { ...CREATE, systemIds: ["sys-1", "sys-2"] }, access)
      .execute();
    expect(result.ok).toBe(false);
    expect(String(result.error)).toContain("for one of the chosen items");
  });

  it("does not hand over an open incident the account may not see", async () => {
    const world = setup({ existing: incident({ id: "inc-hidden" }), reused: true });
    const access = fakeRunAsAccess({
      accessRules: [],
      roles: { "catalog.system:sys-1": "operate" },
    });
    const step = world.run("create", { ...CREATE, dedupe_open_for_system: true }, access);
    for (const result of [await step.dryRun(), await step.execute()]) {
      expect(result.ok).toBe(false);
      expect(result.artifact).toBeUndefined();
    }
  });
});

describe("incident steps tell the same people as a person's change", () => {
  const all = fakeRunAsAccess();
  const titles = (world: ReturnType<typeof setup>) =>
    world.notifyFollowers.mock.calls.map(([input]) => input.title);

  it("announces an opened incident with its first message", async () => {
    const world = setup();
    await world.run("create", { ...CREATE, initialMessage: "We are on it" }, all).execute();
    expect(titles(world)).toEqual(["Incident reported: Checkout is down"]);
    expect(world.notifyFollowers.mock.calls[0]![0].body).toContain("We are on it");
    expect(world.upsertNotificationResource).toHaveBeenCalledTimes(1);
    expect(world.invalidateForMutation).toHaveBeenCalledTimes(1);
    expect(world.signalService.getRecordedSignals()).toHaveLength(1);
  });

  for (const [step, config] of STEPS) {
    it(`${step} drops the caches, then tells open pages`, async () => {
      const world = setup();
      await world.run(step, config, all).execute();
      expect(world.invalidateForMutation).toHaveBeenCalledWith({
        incidentId: "inc-1",
        systemIds: ["sys-1"],
      });
      expect(world.signalService.getRecordedSignals()).toEqual([
        expect.objectContaining({
          signal: INCIDENT_UPDATED,
          payload: expect.objectContaining({
            incidentId: "inc-1",
            systemIds: ["sys-1"],
          }),
        }),
      ]);
    });
  }

  it("announces nothing when a step reuses the open incident", async () => {
    const world = setup({ reused: true });
    const result = await world
      .run("create", { ...CREATE, dedupe_open_for_system: true }, all)
      .execute();
    expect(result.ok).toBe(true);
    expect(titles(world)).toEqual([]);
  });

  it("announces resolutions, updates and reopening", async () => {
    const resolved = setup();
    await resolved.run("resolve", { incidentId: "inc-1" }, all).execute();
    expect(titles(resolved)).toEqual(["Incident resolved: Checkout is down"]);

    const updated = setup();
    await updated
      .run("add_update", { incidentId: "inc-1", message: "Looking" }, all)
      .execute();
    expect(titles(updated)).toEqual(["Incident updated: Checkout is down"]);

    const reopened = setup({ existing: incident({ status: "resolved" }) });
    await reopened
      .run("update_status", { incidentId: "inc-1", status: "investigating" }, all)
      .execute();
    expect(titles(reopened)).toEqual(["Incident reopened: Checkout is down"]);
  });

  it("does not fail (and so repeat) a saved change when the follow-up fails", async () => {
    const world = setup({ brokenCache: true });
    expect((await world.run("create", CREATE, all).execute()).ok).toBe(true);
  });

  it("names the change by the status it leaves", () => {
    expect(timelineVerb({ previousStatus: "fixing", statusChange: undefined })).toBe("updated");
    expect(timelineVerb({ previousStatus: "resolved", statusChange: "resolved" })).toBe("updated");
    expect(timelineVerb({ previousStatus: "fixing", statusChange: "resolved" })).toBe("resolved");
    expect(timelineVerb({ previousStatus: "resolved", statusChange: "fixing" })).toBe("reopened");
  });
});
