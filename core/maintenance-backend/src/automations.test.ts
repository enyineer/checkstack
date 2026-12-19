/**
 * Behaviour tests for the maintenance automation actions.
 *
 * The maintenance domain is now a Model-B PLUGIN-BACKED entity (reactive
 * automation engine §10.2): the `maintenances` table IS the current-state
 * storage. Mutation actions drive the REAL write through `handle.mutate`
 * (the write runs inside `apply`); these tests assert the mutate is keyed by
 * maintenance id and `apply` returns the §10.2 entity shape.
 */
import { entityKind } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { toJsonSchema } from "@checkstack/backend-api";
import type { Logger, RpcClient } from "@checkstack/backend-api";
import type { EntityHandle, EntityMutationOpts } from "@checkstack/automation-backend-api";
import { createMockLogger, createMockRpcClient, stubRpcClient } from "@checkstack/test-utils-backend";

import {
  clearedWindowsArtifactType,
  createMaintenanceActions,
  maintenanceArtifactType,
} from "./automations";
import {
  maintenanceEntityStateSchema,
  type MaintenanceEntityState,
} from "./entity";
import type { MaintenanceService } from "./service";

const logger = createMockLogger() as Logger;

const ctxBase = {
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  logger,
  getService: async <T,>(): Promise<T> => {
    throw new Error("not used");
  },
  rpcClient: createMockRpcClient(),
};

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
  const closeMock = mock(async (_id: string, _msg?: string) => args.closeReturn);
  return {
    createMaintenance: createMock,
    updateMaintenance: updateMock,
    addUpdate: addUpdateMock,
    getMaintenance: getMock,
    getMaintenancesForSystem: activeMock,
    closeMaintenance: closeMock,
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

    expect(result.success).toBe(true);
    if (!result.success) return;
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

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toMatch(/not found/i);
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

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toMatch(/not found/i);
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
    };
    expect(call.systemIds).toEqual(["sys-1"]);
    expect(call.startAt.toISOString()).toBe("2026-05-29T11:00:00.000Z");
    expect(call.endAt.toISOString()).toBe("2026-05-29T12:00:00.000Z");
    expect(entityHandle.mutates).toHaveLength(1);
    expect(entityHandle.mutates[0]!.next.systemIds).toEqual(["sys-1"]);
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

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(true);
    if (!result.success) return;
    const artifact = result.artifact as { closedMaintenanceIds: string[] };
    expect(artifact.closedMaintenanceIds).toEqual([]);
    expect(entityHandle.mutates).toHaveLength(0);
  });
});

describe("onChanged (signal + cache follow-ups for automation writes)", () => {
  const run = async ({
    actionIndex,
    config,
    service,
  }: {
    actionIndex: number;
    config: unknown;
    service: ReturnType<typeof makeService>;
  }) => {
    const changes: Array<{
      maintenanceId: string;
      systemIds: string[];
      action: string;
    }> = [];
    const actions = createMaintenanceActions({
      service,
      entityHandle: makeEntityHandle(),
      onChanged: async (change) => {
        changes.push(change);
      },
    });
    await actions[actionIndex]!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: config as never,
    });
    return changes;
  };

  it("reports a created window", async () => {
    const changes = await run({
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
  });

  it("reports the union of old and new systems on update", async () => {
    const changes = await run({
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
  });

  it("reports a completing add_update as closed", async () => {
    const changes = await run({
      actionIndex: 2,
      service: makeService({
        getMaintenanceReturn: { ...sampleRow, status: "completed" },
      }),
      config: { maintenanceId: "m-1", message: "done", statusChange: "completed" },
    });
    expect(changes[0]!.action).toBe("closed");
  });

  it("reports one change per closed window and none on a miss", async () => {
    const closed = await run({
      actionIndex: 4,
      service: makeService({
        activeForSystem: [sampleRow, { ...sampleRow, id: "m-2" }],
        closeReturn: sampleRow,
      }),
      config: { systemId: "sys-1" },
    });
    expect(closed).toHaveLength(2);
    const none = await run({
      actionIndex: 4,
      service: makeService({ activeForSystem: [] }),
      config: { systemId: "sys-1" },
    });
    expect(none).toHaveLength(0);
  });

  it("does not report anything when the update target is missing", async () => {
    const changes = await run({
      actionIndex: 1,
      service: makeService({ updateReturn: undefined }),
      config: { maintenanceId: "missing", title: "x" },
    });
    expect(changes).toHaveLength(0);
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
    expect(result.success).toBe(true);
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
    expect(result.success).toBe(false);
    expect(result.error).toContain("endAt must be after startAt");
    expect(result.error).toContain("System ghost");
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
      expect(result.success).toBe(false);
      expect(result.error).toContain("Maintenance not found: gone");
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
    expect(result.success).toBe(false);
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
