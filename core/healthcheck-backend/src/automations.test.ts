/**
 * Behavior tests for the healthcheck automation triggers + actions.
 */
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { runAsProblems, triggerPayloadSchema } from "@checkstack/automation-backend-api";
import { describe, expect, it, mock } from "bun:test";
import { coreHooks } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { QueueManager } from "@checkstack/queue-api";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";

import {
  assignmentArtifactType,
  checkFailedTrigger,
  createHealthCheckActions,
  type HealthCheckActionDeps,
  healthCheckTriggers,
  healthEntityTriggers,
  systemDegradedTrigger,
  systemHealthChangedTrigger,
  systemHealthyTrigger,
} from "./automations";
import { healthCheckHooks } from "@checkstack/healthcheck-backend-api";
import type { HealthEntityState } from "./health-entity";
import type { HealthCheckService } from "./service";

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

const afterAssignmentToggle = mock(async (_args: { systemId: string }) => {});

describe("healthcheck triggers", () => {
  it("exposes the three entity triggers and the hook-backed one in a stable order", () => {
    expect(healthEntityTriggers).toEqual([
      systemDegradedTrigger,
      systemHealthyTrigger,
      systemHealthChangedTrigger,
    ]);
    expect(healthCheckTriggers).toHaveLength(2);
    expect(healthCheckTriggers[0]).toBe(
      checkFailedTrigger as unknown as (typeof healthCheckTriggers)[number],
    );
    expect(healthCheckTriggers[1]?.id).toBe("numeric_state");
  });

  it("validates checkFailed payload and extracts systemId", () => {
    const ok = triggerPayloadSchema({ trigger: checkFailedTrigger }).safeParse({
      systemId: "sys-1",
      configurationId: "cfg-1",
      status: "unhealthy",
      timestamp: "2026-05-29T12:00:00Z",
    });
    expect(ok.success).toBe(true);
    expect(
      checkFailedTrigger.contextKey?.({ payload: {
        systemId: "sys-1",
        configurationId: "cfg-1",
        status: "unhealthy",
        timestamp: "2026-05-29T12:00:00Z",
      } }),
    ).toBe("sys-1");
  });


  it("extracts systemId as the contextKey on all three (bare rollup, no environmentId)", () => {
    const degradedOrChanged = {
      systemId: "sys-1",
      previousStatus: "healthy",
      newStatus: "degraded",
      healthyChecks: 1,
      totalChecks: 2,
      timestamp: "2026-05-29T11:00:00Z",
    } as const;
    const healthy = {
      systemId: "sys-1",
      previousStatus: "degraded",
      healthyChecks: 2,
      totalChecks: 2,
      timestamp: "2026-05-29T11:00:00Z",
    } as const;
    expect(systemDegradedTrigger.contextKey?.({ payload: degradedOrChanged })).toBe("sys-1");
    expect(systemHealthyTrigger.contextKey?.({ payload: healthy })).toBe("sys-1");
    expect(systemHealthChangedTrigger.contextKey?.({ payload: degradedOrChanged })).toBe(
      "sys-1",
    );
  });

  it("partitions the contextKey per-(system, environment) when environmentId is present", () => {
    // Per-env partition: two failing envs of one system share a SYSTEM
    // but NOT a flapping/dwell/dedup window — automations get N distinct
    // `system_health_changed` events with independent partitions. The bare
    // rollup change (no environmentId) keys on the bare systemId alone so
    // existing recipes keep working.
    const prodSpread = {
      systemId: "sys-1",
      environmentId: "prod",
      previousStatus: "healthy",
      newStatus: "unhealthy",
      healthyChecks: 1,
      totalChecks: 2,
      timestamp: "2026-05-29T11:00:00Z",
    } as const;
    const stagingSpread = {
      ...prodSpread,
      environmentId: "staging",
    } as const;
    const rollup = {
      systemId: "sys-1",
      previousStatus: "degraded",
      newStatus: "unhealthy",
      healthyChecks: 1,
      totalChecks: 2,
      timestamp: "2026-05-29T11:00:00Z",
    } as const;

    expect(systemHealthChangedTrigger.contextKey?.({ payload: prodSpread })).toBe(
      "sys-1::prod",
    );
    expect(systemHealthChangedTrigger.contextKey?.({ payload: stagingSpread })).toBe(
      "sys-1::staging",
    );
    // Rollup stays system-scoped.
    expect(systemHealthChangedTrigger.contextKey?.({ payload: rollup })).toBe("sys-1");
    // The directional triggers use the SAME partition function (they share
    // the schema's { systemId, environmentId? } fields by structural type).
    expect(systemDegradedTrigger.contextKey?.({ payload: prodSpread })).toBe("sys-1::prod");
    expect(systemHealthyTrigger.contextKey?.({ payload: prodSpread })).toBe("sys-1::prod");
  });
});

describe("what a health trigger with a duration waits on", () => {
  const holds = (status: HealthEntityState["status"]) => {
    const state = { status, healthyChecks: 0, totalChecks: 1 };
    const payload = {
      systemId: "s1",
      previousStatus: "healthy",
      newStatus: "unhealthy",
      healthyChecks: 0,
      totalChecks: 1,
      timestamp: "2026-01-01T00:00:00.000Z",
    } as const;
    return {
      degraded: systemDegradedTrigger.stillHolds?.({ state, payload }),
      healthy: systemHealthyTrigger.stillHolds?.({ state, payload }),
      changed: systemHealthChangedTrigger.stillHolds?.({ state, payload }),
    };
  };

  it("ends when nothing measures the system any more, and survives getting worse", () => {
    expect(holds("degraded")).toEqual({ degraded: true, healthy: false, changed: false });
    expect(holds("unhealthy")).toEqual({ degraded: true, healthy: false, changed: true });
    expect(holds("healthy")).toEqual({ degraded: false, healthy: true, changed: false });
    expect(holds("unknown")).toEqual({ degraded: false, healthy: false, changed: false });
  });
});

describe("assignmentArtifactType", () => {
  it("validates the canonical assignment artifact", () => {
    const ok = assignmentArtifactType.schema.safeValidate({
      systemId: "sys-1",
      configurationId: "cfg-1",
      enabled: true,
    });
    expect(ok.success).toBe(true);
  });
});

const FAKE_TX = { __tx: true };

function makeService(args: {
  setAssignmentEnabledReturn?: boolean;
  enqueueEnvironmentIds?: (string | null)[];
}): HealthCheckService & { setMock: ReturnType<typeof mock> } {
  const setMock = mock(
    async (
      _sysId: string,
      _cfgId: string,
      _enabled: boolean,
      options?: { inTransaction?: (args: { tx: unknown }) => Promise<void> },
    ) => {
      const updated = args.setAssignmentEnabledReturn ?? true;
      // Like the real service: the in-transaction hook runs only when a row was written.
      if (updated) await options?.inTransaction?.({ tx: FAKE_TX });
      return updated;
    },
  );
  const resolveEnqueueEnvironmentIds = mock(
    async () => args.enqueueEnvironmentIds ?? [null],
  );
  return {
    setAssignmentEnabled: setMock,
    resolveEnqueueEnvironmentIds,
    setMock,
  } as unknown as HealthCheckService & { setMock: ReturnType<typeof mock> };
}

interface QueueEnqueueRecorder {
  queueManager: QueueManager;
  enqueueMock: ReturnType<typeof mock>;
}

function makeQueueManager(): QueueEnqueueRecorder {
  const enqueueMock = mock(async (_payload: unknown) => "job-id");
  const queue = {
    enqueue: enqueueMock,
    // Other queue methods aren't exercised by the action.
  };
  const queueManager = {
    getQueue: () => queue,
  } as unknown as QueueManager;
  return { queueManager, enqueueMock };
}

// The actions only need a catalog client shape for `run_now`, which delegates
// environment resolution to the service mock, so a bare stub suffices.
const catalogClientStub =
  {} as unknown as HealthCheckActionDeps["catalogClient"];

describe("healthcheck.run_now", () => {
  it("enqueues a one-off job and emits an enqueued=true artifact", async () => {
    const service = makeService({});
    const { queueManager, enqueueMock } = makeQueueManager();
    const emitHook = mock(async (_args: { hook: unknown; payload: unknown }) => {});
    const [runNow] = createHealthCheckActions({
      service,
      queueManager,
      catalogClient: catalogClientStub,
      emitHook: emitHook as never,
      afterAssignmentToggle,
    });

    const result = await runNow!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", configurationId: "cfg-1" } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.externalId).toBe("sys-1:cfg-1");
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock.mock.calls[0]![0]).toEqual({
      data: {
        configId: "cfg-1",
        systemId: "sys-1",
        environmentId: null,
      },
    });
    // run_now doesn't mutate any DB row → no hook to emit.
    expect(emitHook).not.toHaveBeenCalled();
  });

  it("enqueues one job per effective environment slice", async () => {
    const service = makeService({ enqueueEnvironmentIds: ["prod", "staging"] });
    const { queueManager, enqueueMock } = makeQueueManager();
    const emitHook = mock(async (_args: { hook: unknown; payload: unknown }) => {});
    const [runNow] = createHealthCheckActions({
      service,
      queueManager,
      catalogClient: catalogClientStub,
      emitHook: emitHook as never,
      afterAssignmentToggle,
    });

    const result = await runNow!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", configurationId: "cfg-1" } as never,
    });

    expect(result.ok).toBe(true);
    expect(enqueueMock).toHaveBeenCalledTimes(2);
    expect(enqueueMock.mock.calls[0]![0]).toEqual({
      data: {
        configId: "cfg-1",
        systemId: "sys-1",
        environmentId: "prod",
      },
    });
    expect(enqueueMock.mock.calls[1]![0]).toEqual({
      data: {
        configId: "cfg-1",
        systemId: "sys-1",
        environmentId: "staging",
      },
    });
  });
});

describe("healthcheck.run_now with nothing to run", () => {
  it("fails with a reason instead of starting a run without an environment", async () => {
    const service = makeService({ enqueueEnvironmentIds: [] });
    const { queueManager, enqueueMock } = makeQueueManager();
    const [runNow] = createHealthCheckActions({
      service,
      queueManager,
      catalogClient: catalogClientStub,
      emitHook: (async () => {}) as never,
      afterAssignmentToggle,
    });
    const result = await runNow!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", configurationId: "cfg-1" } as never,
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("nothing to run") });
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});

describe("healthcheck.enable_assignment", () => {
  it("flips enabled=true on the existing row, fires assignmentChanged, and emits the artifact", async () => {
    const service = makeService({ setAssignmentEnabledReturn: true });
    const { queueManager } = makeQueueManager();
    const emitHook = mock(async (_args: { hook: unknown; payload: unknown }) => {});
    const [, enable] = createHealthCheckActions({
      service,
      queueManager,
      catalogClient: catalogClientStub,
      emitHook: emitHook as never,
      afterAssignmentToggle,
    });

    const result = await enable!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", configurationId: "cfg-1" } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.artifact as { enabled: boolean }).enabled).toBe(true);
    expect(service.setMock.mock.calls[0]!.slice(0, 3)).toEqual(["sys-1", "cfg-1", true]);
    // `core.resource.updated` rides the write's transaction; assignmentChanged follows.
    expect(emitHook).toHaveBeenCalledTimes(2);
    const updatedCall = emitHook.mock.calls[0]![0] as unknown as {
      hook: unknown;
      payload: unknown;
      tx: unknown;
    };
    expect(updatedCall.hook).toBe(coreHooks.resourceUpdated);
    expect(updatedCall.tx).toBe(FAKE_TX);
    expect(updatedCall.payload).toEqual({
      resourceType: healthCheckResourceTypes.configuration,
      ids: ["cfg-1"],
      changedFields: ["assignments"],
    });
    expect(emitHook.mock.calls[1]![0].hook).toBe(healthCheckHooks.assignmentChanged);
    // Without this the check would not be scheduled until something else did it.
    expect(afterAssignmentToggle).toHaveBeenLastCalledWith({ systemId: "sys-1" });
  });

  it("returns failure when the assignment row does not exist", async () => {
    const service = makeService({ setAssignmentEnabledReturn: false });
    const { queueManager } = makeQueueManager();
    const emitHook = mock(async (_args: { hook: unknown; payload: unknown }) => {});
    const [, enable] = createHealthCheckActions({
      service,
      queueManager,
      catalogClient: catalogClientStub,
      emitHook: emitHook as never,
      afterAssignmentToggle,
    });

    const result = await enable!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", configurationId: "missing" } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/not assigned to this system/);
    expect(emitHook).not.toHaveBeenCalled();
  });
});

describe("healthcheck.disable_assignment", () => {
  it("flips enabled=false on the existing row and emits the artifact", async () => {
    const service = makeService({ setAssignmentEnabledReturn: true });
    const { queueManager } = makeQueueManager();
    const emitHook = mock(async (_args: { hook: unknown; payload: unknown }) => {});
    const [, , disable] = createHealthCheckActions({
      service,
      queueManager,
      catalogClient: catalogClientStub,
      emitHook: emitHook as never,
      afterAssignmentToggle,
    });

    const result = await disable!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", configurationId: "cfg-1" } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.artifact as { enabled: boolean }).enabled).toBe(false);
    expect(service.setMock.mock.calls[0]!.slice(0, 3)).toEqual(["sys-1", "cfg-1", false]);
    const updatedCall = emitHook.mock.calls[0]![0] as unknown as { hook: unknown; tx: unknown };
    expect(updatedCall.hook).toBe(coreHooks.resourceUpdated);
    expect(updatedCall.tx).toBe(FAKE_TX);
  });
});

// ─── dry runs ──────────────────────────────────────────────────────────

function dryRunSetup(args: { assigned: boolean; enabled?: boolean }) {
  const setAssignmentEnabled = mock(async () => true);
  const resolveEnqueueEnvironmentIds = mock(async () => ["env-1", "env-2"]);
  const service = {
    setAssignmentEnabled,
    resolveEnqueueEnvironmentIds,
    getSystemAssociations: mock(async () =>
      args.assigned
        ? [
            {
              configurationId: "cfg-1",
              configurationName: "HTTP check",
              enabled: args.enabled ?? true,
            },
          ]
        : [],
    ),
  } as unknown as HealthCheckService;
  const { queueManager, enqueueMock } = makeQueueManager();
  const emitHook = mock(async (_args: { hook: unknown; payload: unknown }) => {});
  const actions = createHealthCheckActions({
    service,
    queueManager,
    catalogClient: catalogClientStub,
    emitHook: emitHook as never,
    afterAssignmentToggle,
  });
  return { actions, setAssignmentEnabled, enqueueMock, emitHook };
}

const dryCtx = {
  ...ctxBase,
  consumedArtifacts: {},
  config: { systemId: "sys-1", configurationId: "cfg-1" } as never,
};

describe("healthcheck.run_now dry run", () => {
  it("lists the jobs it would enqueue and enqueues none", async () => {
    const { actions, enqueueMock } = dryRunSetup({ assigned: true });
    const result = await actions[0]!.dryRun!(dryCtx);
    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("2 one-off run(s)");
    expect(result.dryRun?.payload).toEqual({
      queue: expect.any(String),
      jobs: [
        { configId: "cfg-1", systemId: "sys-1", environmentId: "env-1" },
        { configId: "cfg-1", systemId: "sys-1", environmentId: "env-2" },
      ],
    });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("reports a missing assignment", async () => {
    const { actions, enqueueMock } = dryRunSetup({ assigned: false });
    const result = await actions[0]!.dryRun!(dryCtx);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not assigned to this system");
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});

describe("healthcheck enable/disable assignment dry run", () => {
  it("reports before -> after for enable and writes nothing", async () => {
    const { actions, setAssignmentEnabled, emitHook } = dryRunSetup({
      assigned: true,
      enabled: false,
    });
    const result = await actions[1]!.dryRun!(dryCtx);
    expect(result.ok).toBe(true);
    expect(result.dryRun?.payload).toEqual({
      systemId: "sys-1",
      configurationId: "cfg-1",
      before: { enabled: false },
      after: { enabled: true },
    });
    expect(setAssignmentEnabled).not.toHaveBeenCalled();
    expect(emitHook).not.toHaveBeenCalled();
  });

  it("reports before -> after for disable and a no-op when already disabled", async () => {
    const { actions, setAssignmentEnabled } = dryRunSetup({
      assigned: true,
      enabled: false,
    });
    const result = await actions[2]!.dryRun!(dryCtx);
    expect(result.dryRun?.summary).toContain("already disabled");
    expect(setAssignmentEnabled).not.toHaveBeenCalled();
  });

  it("reports a missing assignment for both toggles", async () => {
    const { actions, setAssignmentEnabled } = dryRunSetup({ assigned: false });
    for (const index of [1, 2]) {
      const result = await actions[index]!.dryRun!(dryCtx);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("not assigned to this system");
    }
    expect(setAssignmentEnabled).not.toHaveBeenCalled();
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

describe("health-check actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const [runNow, enable] = createHealthCheckActions({} as never);
    const cases = [
      { schema: runNow!.config.schema, fields: ["systemId", "configurationId"] },
      { schema: enable!.config.schema, fields: ["systemId", "configurationId"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});

describe("health check steps are held to the service account's access", () => {
  const steps = ["run_now", "enable_assignment", "disable_assignment"];
  const run = async (
    id: string,
    runAsAccess: ReturnType<typeof fakeRunAsAccess> | undefined,
  ) => {
    const { actions, setAssignmentEnabled, enqueueMock } = dryRunSetup({
      assigned: true,
    });
    const action = actions.find((candidate) => candidate.id === id)!;
    const dryRun = await action.dryRun!({ ...dryCtx, runAsAccess });
    const result = await action.execute({ ...dryCtx, runAsAccess });
    return {
      ok: [dryRun.ok, result.ok],
      text: `${dryRun.error} ${result.error}`,
      writes:
        setAssignmentEnabled.mock.calls.length + enqueueMock.mock.calls.length,
    };
  };

  for (const id of steps) {
    it(`${id} runs with a team role on the system`, async () => {
      const verdict = await run(
        id,
        fakeRunAsAccess({
          accessRules: [],
          roles: { "catalog.system:sys-1": id === "run_now" ? "operate" : "manage" },
        }),
      );
      expect(verdict.ok).toEqual([true, true]);
      expect(verdict.writes).toBeGreaterThan(0);
    });

    it(`${id} changes nothing for anybody else`, async () => {
      for (const access of [
        undefined,
        fakeRunAsAccess({
          accessRules: ["healthcheck.healthcheck.read", "catalog.system.read"],
        }),
        fakeRunAsAccess({
          accessRules: [],
          roles: { "catalog.system:sys-2": "manage" },
        }),
        fakeRunAsAccess({ privateObjects: ["catalog.system:sys-1"] }),
      ]) {
        const verdict = await run(id, access);
        expect(verdict.ok).toEqual([false, false]);
        expect(verdict.writes).toBe(0);
        expect(verdict.text).not.toContain("HTTP check");
      }
    });
  }

  it("running a check needs less than turning it on or off", async () => {
    const operator = fakeRunAsAccess({
      accessRules: ["healthcheck.healthcheck.operate", "catalog.system.read"],
    });
    expect((await run("run_now", operator)).ok).toEqual([true, true]);
    expect((await run("enable_assignment", operator)).ok).toEqual([false, false]);
  });
});

describe("a check that is private to a team", () => {
  const payload = {
    systemId: "sys-1",
    configurationId: "cfg-1",
    status: "unhealthy" as const,
    environmentId: null,
    result: { body: "collected" },
    timestamp: "2026-01-01T00:00:00.000Z",
  };
  const CHECK = "healthcheck.healthcheck:cfg-1";
  const account = (accessRules: string[], role?: "read" | "manage") =>
    fakeRunAsAccess({
      accessRules,
      privateObjects: [CHECK],
      roles: role ? { [CHECK]: role } : {},
    });

  for (const trigger of healthCheckTriggers) {
    it(`reaches ${trigger.id} only through a role on the check`, async () => {
      const problems = (runAsAccess: ReturnType<typeof account>) =>
        runAsProblems({ runAsAccess, requires: trigger.reads?.({ payload }) ?? [] });
      expect(await problems(account(["catalog.system.read"]))).toHaveLength(1);
      expect(
        await problems(account(["catalog.system.read", "healthcheck.healthcheck.read"])),
      ).toHaveLength(1);
      expect(await problems(account(["catalog.system.read"], "read"))).toEqual([]);
      expect(await problems(account([], "manage"))).toHaveLength(1);
    });

    it(`${trigger.id} carries the collected result only for a manager of the check`, async () => {
      const visible = (role: "read" | "manage") =>
        trigger.visiblePayload?.({ payload, runAsAccess: account([], role) });
      expect(await visible("read")).toEqual({ ...payload, result: undefined });
      expect(await visible("manage")).toEqual(payload);
    });
  }
});
