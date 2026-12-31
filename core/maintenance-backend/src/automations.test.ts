/**
 * Behavior tests for the maintenance automation actions.
 *
 * The maintenance domain is now a Model-B PLUGIN-BACKED entity (reactive
 * automation engine §10.2): the `maintenances` table IS the current-state
 * storage. Mutation actions drive the REAL write through `handle.mutate`
 * (the write runs inside `apply`); these tests assert the mutate is keyed by
 * maintenance id and `apply` returns the §10.2 entity shape.
 */
import { runAsProblems } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { createMaintenanceAftermath, timelineVerb, type MaintenanceChange } from "./aftermath";
import { entityKind, toJsonSchema } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { EntityHandle, EntityMutationOpts } from "@checkstack/automation-backend-api";
import { createMockLogger, createMockRpcClient, stubRpcClient } from "@checkstack/test-utils-backend";

import {
  clearedWindowsArtifactType,
  createMaintenanceActions,
  maintenanceArtifactType,
  maintenanceWindowTriggers,
} from "./automations";
import {
  maintenanceEntityStateSchema,
  type MaintenanceEntityState,
} from "./entity";
import type { MaintenanceService } from "./service";

const logger = createMockLogger() as Logger;

const ctxBase = {
  runAsAccess: fakeRunAsAccess(),
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  logger,
  getService: async <T,>(): Promise<T> => {
    throw new Error("not used");
  },
  rpcClient: createMockRpcClient(),
};

const namedSystems = stubRpcClient({
  forPlugin: () => ({ getSystem: async () => ({ id: "sys-1", name: "Payments" }) }),
});

interface RecordedMutate {
  id: string;
  next: MaintenanceEntityState;
  opts?: EntityMutationOpts;
}

/**
 * A fake PLUGIN-BACKED entity handle that records `mutate` / `remove` calls
 * for assertion. `mutate` runs the driven `apply()` (the action's real write)
 * and captures the returned next-state, mirroring how the framework drives a
 * plugin-backed write.
 */
function makeEntityHandle(): EntityHandle<MaintenanceEntityState> & {
  mutates: RecordedMutate[];
  removes: string[];
} {
  const mutates: RecordedMutate[] = [];
  const removes: string[] = [];
  return {
    kind: entityKind("maintenance"),
    state: maintenanceEntityStateSchema,
    mutates,
    removes,
    async mutate(input) {
      const next = await input.apply();
      mutates.push({ id: input.id, next, opts: input.opts });
      return next;
    },
    async get() {
      return undefined;
    },
    async getMany() {
      return {};
    },
    async remove(input) {
      // Plugin-backed remove takes `{ id, apply }`; run apply + record the id.
      await input.apply();
      removes.push(input.id);
    },
    async inStateSince() {
      return null;
    },
    async inStateForMs() {
      return 0;
    },
    async transitionCount() {
      return 0;
    },
  };
}

describe("maintenanceArtifactType", () => {
  it("validates the canonical artifact shape", () => {
    const ok = maintenanceArtifactType.schema.safeValidate({
      maintenanceId: "m-1",
      status: "scheduled",
      systemIds: ["sys-1"],
      startAt: "2026-05-29T11:00:00Z",
      endAt: "2026-05-29T12:00:00Z",
    });
    expect(ok.success).toBe(true);
  });
});

// ─── Actions ───────────────────────────────────────────────────────────

interface FakeMaintenance {
  id: string;
  title: string;
  description?: string;
  status: string;
  systemIds: string[];
  startAt: Date;
  endAt: Date;
}

function makeService(args: {
  rowToReturn?: FakeMaintenance;
  updateReturn?: FakeMaintenance | undefined;
  getMaintenanceReturn?: FakeMaintenance | undefined;
  activeForSystem?: FakeMaintenance[];
  closeReturn?: FakeMaintenance | undefined;
  /** The status the database holds; the rows carry the one the clock says. */
  storedStatus?: MaintenanceEntityState["status"];
}): MaintenanceService & {
  createMock: ReturnType<typeof mock>;
  updateMock: ReturnType<typeof mock>;
  addUpdateMock: ReturnType<typeof mock>;
  getMock: ReturnType<typeof mock>;
  activeMock: ReturnType<typeof mock>;
  closeMock: ReturnType<typeof mock>;
} {
  // The real service inserts with the server-generated id passed as the 2nd
  // arg and returns the row carrying THAT id. Echo it so the entity key (the
  // generated id) and the returned `externalId` agree, like production.
  const createMock = mock(async (_input: unknown, id?: string) =>
    args.rowToReturn ? { ...args.rowToReturn, id: id ?? args.rowToReturn.id } : args.rowToReturn,
  );
  const updateMock = mock(async (_input: unknown) => args.updateReturn);
  const addUpdateMock = mock(async (_input: unknown) => ({
    id: "upd-1",
    maintenanceId: "m-1",
    message: "x",
    statusChange: undefined,
    createdBy: undefined,
    createdAt: new Date(),
  }));
  const getMock = mock(async (_id: string) => args.getMaintenanceReturn);
  const activeMock = mock(async (_id: string) => args.activeForSystem ?? []);
  const closeMock = mock(async (_id: string, _msg?: string) =>
    args.closeReturn
      ? { maintenance: args.closeReturn, outcome: "closed" as const }
      : undefined,
  );
  return {
    createMaintenance: createMock,
    updateMaintenance: updateMock,
    addUpdate: addUpdateMock,
    getMaintenance: getMock,
    getMaintenancesForSystem: activeMock,
    closeMaintenance: closeMock,
    getManyEntityStates: async (ids: string[]) =>
      args.storedStatus
        ? Object.fromEntries(
            ids.map((id) => [
              id,
              {
                status: args.storedStatus,
                systemIds: ["sys-1"],
                startAt: "2026-05-29T11:00:00.000Z",
                endAt: "2026-05-29T12:00:00.000Z",
              },
            ]),
          )
        : {},
    createMock,
    updateMock,
    addUpdateMock,
    getMock,
    activeMock,
    closeMock,
  } as unknown as MaintenanceService & {
    createMock: ReturnType<typeof mock>;
    updateMock: ReturnType<typeof mock>;
    addUpdateMock: ReturnType<typeof mock>;
    getMock: ReturnType<typeof mock>;
    activeMock: ReturnType<typeof mock>;
    closeMock: ReturnType<typeof mock>;
  };
}

const sampleRow: FakeMaintenance = {
  id: "m-1",
  title: "Deploy",
  status: "scheduled",
  systemIds: ["sys-1"],
  startAt: new Date("2026-05-29T11:00:00Z"),
  endAt: new Date("2026-05-29T12:00:00Z"),
};

describe("maintenance.create", () => {
  it("creates a maintenance, mirrors the entity state, and emits a maintenance.window artifact", async () => {
    const service = makeService({ rowToReturn: sampleRow });
    const entityHandle = makeEntityHandle();
    const [create] = createMaintenanceActions({ service, entityHandle });

    const result = await create!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        title: "Deploy",
        systemIds: ["sys-1"],
        startAt: "2026-05-29T11:00:00Z",
        endAt: "2026-05-29T12:00:00Z",
      } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(entityHandle.mutates).toHaveLength(1);
    // The entity is keyed on the server-generated id (the create's `prev`
    // snapshot reads it as absent); the action's `externalId` echoes that
    // same id, so the two MUST agree.
    expect(typeof result.externalId).toBe("string");
    expect(entityHandle.mutates[0]!.id).toBe(result.externalId!);
    expect(entityHandle.mutates[0]!.next).toEqual({
      status: "scheduled",
      systemIds: ["sys-1"],
      startAt: "2026-05-29T11:00:00.000Z",
      endAt: "2026-05-29T12:00:00.000Z",
    });
    // Run-originated writes carry the runId (masking) + the run actor.
    expect(entityHandle.mutates[0]!.opts?.runId).toBe("run-1");
  });
});

describe("maintenance.update", () => {
  it("returns failure and mirrors nothing when the maintenance doesn't exist", async () => {
    const service = makeService({ updateReturn: undefined });
    const entityHandle = makeEntityHandle();
    const [, update] = createMaintenanceActions({ service, entityHandle });

    const result = await update!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { maintenanceId: "missing", title: "x" } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/no longer exists/);
    expect(entityHandle.mutates).toHaveLength(0);
  });

  it("mirrors the updated state on success", async () => {
    const service = makeService({
      // The action probes existence first, then updates inside `apply`.
      getMaintenanceReturn: sampleRow,
      updateReturn: { ...sampleRow, status: "in_progress" },
    });
    const entityHandle = makeEntityHandle();
    const [, update] = createMaintenanceActions({ service, entityHandle });

    const result = await update!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { maintenanceId: "m-1", title: "Deploy v2" } as never,
    });

    expect(result.ok).toBe(true);
    expect(entityHandle.mutates).toHaveLength(1);
    expect(entityHandle.mutates[0]!.next.status).toBe("in_progress");
  });
});

describe("maintenance.add_update", () => {
  it("mirrors the refreshed state when statusChange is 'completed'", async () => {
    const service = makeService({
      getMaintenanceReturn: { ...sampleRow, status: "completed" },
    });
    const entityHandle = makeEntityHandle();
    const [, , addUpdate] = createMaintenanceActions({ service, entityHandle });

    const result = await addUpdate!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        maintenanceId: "m-1",
        message: "done",
        statusChange: "completed",
      } as never,
    });

    expect(result.ok).toBe(true);
    expect(entityHandle.mutates).toHaveLength(1);
    expect(entityHandle.mutates[0]!.next.status).toBe("completed");
  });

  it("returns failure when the maintenance vanishes between addUpdate and getMaintenance", async () => {
    const service = makeService({ getMaintenanceReturn: undefined });
    const entityHandle = makeEntityHandle();
    const [, , addUpdate] = createMaintenanceActions({ service, entityHandle });

    const result = await addUpdate!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { maintenanceId: "m-1", message: "x" } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/no longer exists/);
    expect(entityHandle.mutates).toHaveLength(0);
  });
});

describe("maintenance.set_system", () => {
  it("schedules a now+durationMinutes window and mirrors it covering one system", async () => {
    const service = makeService({ rowToReturn: sampleRow });
    const entityHandle = makeEntityHandle();
    const fixedNow = new Date("2026-05-29T11:00:00Z");
    const [, , , setSystem] = createMaintenanceActions({
      service,
      entityHandle,
      now: () => fixedNow,
    });

    await setSystem!.execute({
      ...ctxBase,
      rpcClient: namedSystems,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        durationMinutes: 60,
      } as never,
    });

    expect(service.createMock).toHaveBeenCalledTimes(1);
    const call = service.createMock.mock.calls[0]![0] as {
      systemIds: string[];
      startAt: Date;
      endAt: Date;
      title: string;
    };
    expect(call.title).toBe("Automation maintenance (Payments)");
    expect(call.systemIds).toEqual(["sys-1"]);
    expect(call.startAt.toISOString()).toBe("2026-05-29T11:00:00.000Z");
    expect(call.endAt.toISOString()).toBe("2026-05-29T12:00:00.000Z");
    expect(entityHandle.mutates).toHaveLength(1);
    expect(entityHandle.mutates[0]!.next.systemIds).toEqual(["sys-1"]);
  });
});

describe("the state a write reports", () => {
  it("is the stored one, so a window that starts now is not started twice", async () => {
    const entityHandle = makeEntityHandle();
    const [, , , setSystem] = createMaintenanceActions({
      // The row reads as running: its start has passed. The job has not
      // started it yet.
      service: makeService({
        rowToReturn: { ...sampleRow, status: "in_progress" },
        storedStatus: "scheduled",
      }),
      entityHandle,
    });
    await setSystem!.execute({
      ...ctxBase,
      rpcClient: namedSystems,
      consumedArtifacts: {},
      config: { systemId: "sys-1", durationMinutes: 60 } as never,
    });
    expect(entityHandle.mutates[0]!.next.status).toBe("scheduled");
  });
});

describe("maintenance.clear_system", () => {
  it("closes every active window for the system + mirrors one state per close", async () => {
    const window1 = { ...sampleRow, id: "m-1", status: "completed" };
    const window2 = { ...sampleRow, id: "m-2" };
    const service = makeService({
      activeForSystem: [window1, window2],
      closeReturn: window1,
    });
    // closeMaintenance returns the same row both times in the fixture
    // — that's fine for this test; we only assert the count + ids.
    const entityHandle = makeEntityHandle();
    const actions = createMaintenanceActions({ service, entityHandle });
    const clearSystem = actions[4]!;

    const result = await clearSystem.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1" } as never,
    });

    expect(result.ok).toBe(true);
    // The artifact conforms to the type the action declares in `produces`
    // (the engine rejects anything else).
    expect(clearSystem.produces?.id).toBe(clearedWindowsArtifactType.id);
    expect(
      clearedWindowsArtifactType.schema.safeValidate(result.artifact).success,
    ).toBe(true);
    expect(service.closeMock).toHaveBeenCalledTimes(2);
    expect(entityHandle.mutates).toHaveLength(2);
    for (const recorded of entityHandle.mutates) {
      expect(recorded.next.status).toBe("completed");
    }
  });

  it("succeeds and mirrors nothing when no windows are active for the system", async () => {
    const service = makeService({ activeForSystem: [] });
    const entityHandle = makeEntityHandle();
    const actions = createMaintenanceActions({ service, entityHandle });
    const clearSystem = actions[4]!;

    const result = await clearSystem.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1" } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as { closedMaintenanceIds: string[] };
    expect(artifact.closedMaintenanceIds).toEqual([]);
    expect(entityHandle.mutates).toHaveLength(0);
  });
});

describe("what follows an automation's write (caches, open pages, followers)", () => {
  const run = async ({
    actionIndex,
    config,
    service,
    brokenCache = false,
  }: {
    actionIndex: number;
    config: unknown;
    service: ReturnType<typeof makeService>;
    brokenCache?: boolean;
  }) => {
    const changes: MaintenanceChange[] = [];
    const told: string[] = [];
    const actions = createMaintenanceActions({
      service,
      entityHandle: makeEntityHandle(),
      aftermath: createMaintenanceAftermath({
        signalService: {
          broadcast: async ({ payload }: { payload: unknown }) => {
            changes.push(payload as MaintenanceChange);
          },
        } as never,
        cache: {
          invalidateForMutation: async () => {
            if (brokenCache) throw new Error("cache is down");
          },
        },
        catalogClient: { getSystem: async () => null } as never,
        notificationClient: {
          notifyFollowers: async ({ title }: { title: string }) => {
            told.push(title);
          },
          upsertNotificationResource: async () => {},
        } as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger,
      }),
    });
    const result = await actions[actionIndex]!.execute({
      ...ctxBase,
      rpcClient: namedSystems,
      consumedArtifacts: {},
      config: config as never,
    });
    return { changes, told, result };
  };

  it("reports a created window", async () => {
    const { changes, told } = await run({
      actionIndex: 0,
      service: makeService({ rowToReturn: sampleRow }),
      config: {
        title: "Deploy",
        systemIds: ["sys-1"],
        startAt: "2026-05-29T11:00:00Z",
        endAt: "2026-05-29T12:00:00Z",
      },
    });
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ systemIds: ["sys-1"], action: "created" });
    expect(told).toEqual([expect.stringContaining(sampleRow.title)]);
  });

  it("reports the union of old and new systems on update", async () => {
    const { changes, told } = await run({
      actionIndex: 1,
      service: makeService({
        getMaintenanceReturn: sampleRow,
        updateReturn: { ...sampleRow, systemIds: ["sys-2"] },
      }),
      config: { maintenanceId: "m-1", systemIds: ["sys-2"] },
    });
    expect(changes).toHaveLength(1);
    expect(changes[0]!.action).toBe("updated");
    expect([...changes[0]!.systemIds].toSorted()).toEqual(["sys-1", "sys-2"]);
    expect(told).toEqual([]);
  });

  it("reports a completing add_update as closed", async () => {
    const { changes, told } = await run({
      actionIndex: 2,
      service: makeService({
        getMaintenanceReturn: { ...sampleRow, status: "completed" },
      }),
      config: { maintenanceId: "m-1", message: "done", statusChange: "completed" },
    });
    expect(changes[0]!.action).toBe("closed");
    expect(told).toHaveLength(1);
  });

  it("names a start the clock had already reached by the stored status", async () => {
    const { told } = await run({
      actionIndex: 2,
      service: makeService({
        getMaintenanceReturn: { ...sampleRow, status: "in_progress" },
        storedStatus: "scheduled",
      }),
      config: { maintenanceId: "m-1", message: "go", statusChange: "in_progress" },
    });
    expect(told).toEqual([expect.stringContaining("Maintenance started")]);
  });

  it("reports one change per closed window and none on a miss", async () => {
    const { changes: closed, told } = await run({
      actionIndex: 4,
      service: makeService({
        activeForSystem: [sampleRow, { ...sampleRow, id: "m-2" }],
        closeReturn: sampleRow,
      }),
      config: { systemId: "sys-1" },
    });
    expect(closed).toHaveLength(2);
    expect(told).toHaveLength(2);
    const { changes: none } = await run({
      actionIndex: 4,
      service: makeService({ activeForSystem: [] }),
      config: { systemId: "sys-1" },
    });
    expect(none).toHaveLength(0);
  });

  it("does not report anything when the update target is missing", async () => {
    const { changes, told } = await run({
      actionIndex: 1,
      service: makeService({ updateReturn: undefined }),
      config: { maintenanceId: "missing", title: "x" },
    });
    expect(changes).toHaveLength(0);
    expect(told).toEqual([]);
  });

  it("does not fail (and so repeat) a saved window when the follow-up fails", async () => {
    const { result } = await run({
      actionIndex: 3,
      brokenCache: true,
      service: makeService({ rowToReturn: sampleRow }),
      config: { systemId: "sys-1", durationMinutes: 60 },
    });
    expect(result.ok).toBe(true);
  });

  it("names the change by the status it leaves", () => {
    expect(timelineVerb({ previousStatus: "scheduled", statusChange: undefined })).toBe("updated");
    expect(timelineVerb({ previousStatus: "scheduled", statusChange: "in_progress" })).toBe("started");
    expect(timelineVerb({ previousStatus: "in_progress", statusChange: "in_progress" })).toBe("updated");
    expect(timelineVerb({ previousStatus: "in_progress", statusChange: "completed" })).toBe("completed");
  });
});

describe("maintenance dry runs", () => {
  const known = (ids: string[]) =>
    stubRpcClient({
      forPlugin: () => ({
        getSystem: async ({ systemId }: { systemId: string }) => {
          if (!ids.includes(systemId)) throw new Error("nope");
          return { id: systemId };
        },
      }),
    });

  const setup = (args: Parameters<typeof makeService>[0]) => {
    const service = makeService(args);
    const entityHandle = makeEntityHandle();
    const actions = createMaintenanceActions({
      service,
      entityHandle,
      now: () => new Date("2026-06-01T10:00:00Z"),
    });
    const get = (id: string) => {
      const action = actions.find((a) => a.id === id)!;
      expect(typeof action.dryRun).toBe("function");
      return action;
    };
    return { service, entityHandle, get };
  };

  it("create reports the window and writes nothing", async () => {
    const { service, entityHandle, get } = setup({});
    const result = await get("create").dryRun!({
      ...ctxBase,
      rpcClient: known(["sys-1"]),
      consumedArtifacts: {},
      config: {
        title: "Deploy",
        systemIds: ["sys-1"],
        startAt: "2026-06-02T11:00:00Z",
        endAt: "2026-06-02T12:00:00Z",
      } as never,
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.payload).toMatchObject({
      title: "Deploy",
      systemIds: ["sys-1"],
      startAt: "2026-06-02T11:00:00.000Z",
      endAt: "2026-06-02T12:00:00.000Z",
    });
    expect(service.createMock).not.toHaveBeenCalled();
    expect(entityHandle.mutates).toHaveLength(0);
  });

  it("create reports bad dates and unknown systems together", async () => {
    const { service, get } = setup({});
    const result = await get("create").dryRun!({
      ...ctxBase,
      rpcClient: known([]),
      consumedArtifacts: {},
      config: {
        title: "Deploy",
        systemIds: ["ghost"],
        startAt: "2026-06-02T12:00:00Z",
        endAt: "2026-06-02T11:00:00Z",
      } as never,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("endAt must be after startAt");
    expect(result.error).toContain("One of the chosen systems was not found");
    expect(service.createMock).not.toHaveBeenCalled();
  });

  it("update shows before and after per changed field", async () => {
    const { service, get } = setup({ getMaintenanceReturn: sampleRow });
    const result = await get("update").dryRun!({
      ...ctxBase,
      consumedArtifacts: {},
      config: { maintenanceId: "m-1", title: "Deploy v2" } as never,
    });
    expect(result.dryRun?.payload).toEqual({
      maintenanceId: "m-1",
      changes: { title: { before: "Deploy", after: "Deploy v2" } },
    });
    expect(service.updateMock).not.toHaveBeenCalled();
  });

  it("update and add_update report a missing maintenance", async () => {
    const { service, get } = setup({ getMaintenanceReturn: undefined });
    for (const id of ["update", "add_update"]) {
      const result = await get(id).dryRun!({
        ...ctxBase,
        consumedArtifacts: {},
        config: { maintenanceId: "gone", message: "x" } as never,
      });
      expect(result.ok).toBe(false);
      expect(result.error).toContain("This maintenance no longer exists.");
    }
    expect(service.updateMock).not.toHaveBeenCalled();
    expect(service.addUpdateMock).not.toHaveBeenCalled();
  });

  it("add_update shows the status change and posts nothing", async () => {
    const { service, get } = setup({ getMaintenanceReturn: sampleRow });
    const result = await get("add_update").dryRun!({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        maintenanceId: "m-1",
        message: "Started",
        statusChange: "in_progress",
      } as never,
    });
    expect(result.dryRun?.payload).toMatchObject({
      before: { status: "scheduled" },
      after: { status: "in_progress" },
    });
    expect(service.addUpdateMock).not.toHaveBeenCalled();
  });

  it("set_system computes the window from the clock and writes nothing", async () => {
    const { service, get } = setup({});
    const result = await get("set_system").dryRun!({
      ...ctxBase,
      rpcClient: known(["sys-1"]),
      consumedArtifacts: {},
      config: { systemId: "sys-1", durationMinutes: 30 } as never,
    });
    expect(result.dryRun?.payload).toMatchObject({
      startAt: "2026-06-01T10:00:00.000Z",
      endAt: "2026-06-01T10:30:00.000Z",
      systemIds: ["sys-1"],
    });
    expect(service.createMock).not.toHaveBeenCalled();
  });

  it("set_system reports an unknown system", async () => {
    const { get } = setup({});
    const result = await get("set_system").dryRun!({
      ...ctxBase,
      rpcClient: known([]),
      consumedArtifacts: {},
      config: { systemId: "ghost", durationMinutes: 5 } as never,
    });
    expect(result.ok).toBe(false);
  });

  it("clear_system lists the windows it would close without closing", async () => {
    const { service, get } = setup({ activeForSystem: [sampleRow] });
    const result = await get("clear_system").dryRun!({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1" } as never,
    });
    expect(result.dryRun?.payload).toMatchObject({
      windows: [{ maintenanceId: "m-1", after: { status: "completed" } }],
    });
    expect(service.closeMock).not.toHaveBeenCalled();
  });
});


/**
 * The fields of an action's served config JSON Schema that carry no `x-help`
 * with a summary. The form and AI agents both read the served schema.
 */
function fieldsWithoutHelp({
  schema,
  fields,
}: {
  schema: unknown;
  fields: string[];
}): string[] {
  const json = toJsonSchema(schema as never) as {
    properties: Record<string, Record<string, unknown>>;
  };
  return fields.filter((field) => {
    const help = json.properties[field]?.["x-help"] as
      | { summary?: unknown }
      | undefined;
    return typeof help?.summary !== "string" || help.summary.length === 0;
  });
}

describe("maintenance actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const [create, update, addUpdate, setSystem, clearSystem] = createMaintenanceActions({} as never);
    const cases = [
      { schema: create!.config.schema, fields: ["systemIds", "startAt", "endAt", "suppressNotifications"] },
      { schema: update!.config.schema, fields: ["maintenanceId", "systemIds", "startAt", "endAt"] },
      { schema: addUpdate!.config.schema, fields: ["maintenanceId", "message", "statusChange"] },
      { schema: setSystem!.config.schema, fields: ["systemId", "durationMinutes", "suppressNotifications"] },
      { schema: clearSystem!.config.schema, fields: ["systemId"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});

describe("maintenance steps are held to the service account's access", () => {
  const WINDOW = {
    title: "Deploy",
    systemIds: ["sys-1"],
    startAt: "2026-05-29T11:00:00Z",
    endAt: "2026-05-29T12:00:00Z",
  };
  const steps = [
    { id: "create", config: WINDOW },
    { id: "update", config: { maintenanceId: "m-1", title: "x" } },
    { id: "add_update", config: { maintenanceId: "m-1", message: "x" } },
    { id: "set_system", config: { systemId: "sys-1", durationMinutes: 60 } },
    { id: "clear_system", config: { systemId: "sys-1" } },
  ];
  const run = async ({
    id,
    config,
    runAsAccess,
  }: {
    id: string;
    config: unknown;
    runAsAccess: ReturnType<typeof fakeRunAsAccess> | undefined;
  }) => {
    const entityHandle = makeEntityHandle();
    const action = createMaintenanceActions({
      service: makeService({
        rowToReturn: sampleRow,
        getMaintenanceReturn: sampleRow,
        updateReturn: sampleRow,
        activeForSystem: [sampleRow],
        closeReturn: sampleRow,
      }),
      entityHandle,
    }).find((candidate) => candidate.id === id)!;
    const context = {
      ...ctxBase,
      rpcClient: {
        forPlugin: () => ({ getSystem: async () => ({ id: "sys-1" }) }),
      } as never,
      consumedArtifacts: {},
      runAsAccess,
      config: config as never,
    };
    const dryRun = await action.dryRun!(context);
    const real = await action.execute(context);
    expect(dryRun.ok).toBe(real.ok);
    return { result: real, dryRun, writes: entityHandle.mutates.length };
  };

  const allowed = {
    "the rule": fakeRunAsAccess({ accessRules: ["maintenance.maintenance.manage"] }),
    "team roles": fakeRunAsAccess({
      accessRules: [],
      roles: {
        "catalog.system:sys-1": "manage",
        [`maintenance.maintenance:${sampleRow.id}`]: "manage",
        "maintenance.maintenance:m-1": "manage",
      },
    }),
  };
  const refused = {
    "read access": fakeRunAsAccess({
      accessRules: ["maintenance.maintenance.read", "catalog.system.read"],
    }),
    "a role on something else": fakeRunAsAccess({
      accessRules: [],
      roles: { "catalog.system:sys-9": "manage", "maintenance.maintenance:m-9": "manage" },
    }),
    "no service account": undefined,
  };
  for (const { id, config } of steps) {
    for (const [name, runAsAccess] of Object.entries(allowed)) {
      it(`${id} runs with ${name}`, async () => {
        const { result, writes } = await run({ id, config, runAsAccess });
        expect(result.ok).toBe(true);
        expect(writes).toBe(1);
      });
    }
    for (const [name, runAsAccess] of Object.entries(refused)) {
      it(`${id} writes and tells nothing with ${name}`, async () => {
        const { result, dryRun, writes } = await run({ id, config, runAsAccess });
        expect(result.ok).toBe(false);
        expect(`${result.error} ${dryRun.error}`).not.toContain(sampleRow.title);
        expect(writes).toBe(0);
      });
    }
  }

  it("only attaches systems the account may put into maintenance", async () => {
    const { result, writes } = await run({
      id: "update",
      config: { maintenanceId: "m-1", systemIds: ["sys-1", "sys-2"] },
      runAsAccess: allowed["team roles"],
    });
    expect(result.ok).toBe(false);
    expect(String(result.error)).toContain("for one of the chosen items");
    expect(String(result.error)).not.toContain("sys-");
    expect(writes).toBe(0);
  });

  it("closes no window when the account may not close all of them", async () => {
    const { result, writes } = await run({
      id: "clear_system",
      config: { systemId: "sys-1" },
      runAsAccess: fakeRunAsAccess({
        accessRules: [],
        roles: { "catalog.system:sys-1": "manage" },
      }),
    });
    expect(result.ok).toBe(false);
    expect(writes).toBe(0);
  });
});

describe("window triggers and the service account", () => {
  const receives = async (
    systemIds: string[],
    account: Parameters<typeof fakeRunAsAccess>[0],
  ) => {
    const verdicts = await Promise.all(
      maintenanceWindowTriggers.map(async (trigger) => {
        const requires = trigger.reads?.({ payload: { maintenanceId: "m-1", systemIds } });
        const problems = await runAsProblems({
          runAsAccess: fakeRunAsAccess(account),
          requires: requires ?? [],
        });
        return problems.length === 0;
      }),
    );
    expect(new Set(verdicts).size).toBe(1);
    return verdicts[0];
  };
  const systems = "catalog.system.read";
  const maintenances = "maintenance.maintenance.read";
  const privateObjects = ["maintenance.maintenance:m-1"];

  it("need the maintenance, also when it names no system", async () => {
    expect(await receives([], { accessRules: [] })).toBe(false);
    expect(await receives(["sys-1"], { accessRules: [systems] })).toBe(false);
    expect(await receives(["sys-1"], { accessRules: [maintenances] })).toBe(false);
    expect(await receives(["sys-1"], { accessRules: [systems, maintenances] })).toBe(true);
  });

  it("leave a private maintenance on a readable system to its team", async () => {
    const accessRules = [systems, maintenances];
    expect(await receives(["sys-1"], { accessRules, privateObjects })).toBe(false);
    expect(
      await receives(["sys-1"], {
        accessRules,
        privateObjects,
        roles: { "maintenance.maintenance:m-1": "read" },
      }),
    ).toBe(true);
  });
});
