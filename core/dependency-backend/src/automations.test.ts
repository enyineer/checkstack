/**
 * Behavior tests for the dependency automation triggers + actions.
 */
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { triggerPayloadSchema } from "@checkstack/automation-backend-api";
import { describe, expect, it, mock } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createMockLogger, createMockRpcClient, stubRpcClient } from "@checkstack/test-utils-backend";

import {
  createDependencyActions,
  dependencyArtifactType,
  dependencyCreatedTrigger,
  dependencyDeletedTrigger,
  dependencyEntityTriggers,
  dependencyImpactPropagatedTrigger,
  dependencyTriggers,
  dependencyUpdatedTrigger,
} from "./automations";
import type { DependencyService } from "./services/dependency-service";
import { createDependencyLifecycle } from "./services/dependency-lifecycle";
import { withInTransactionFake } from "./services/in-transaction-fake";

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

describe("dependency triggers", () => {
  it("exposes three entity triggers and one hook trigger in a stable order", () => {
    expect(dependencyEntityTriggers).toEqual([
      dependencyCreatedTrigger,
      dependencyUpdatedTrigger,
      dependencyDeletedTrigger,
    ]);
    expect(dependencyTriggers).toHaveLength(1);
    expect(dependencyTriggers[0]).toBe(
      dependencyImpactPropagatedTrigger as (typeof dependencyTriggers)[number],
    );
  });

  it("extracts dependencyId as the contextKey on the edge-lifecycle triggers", () => {
    const payload = {
      dependencyId: "dep-1",
      sourceSystemId: "sys-a",
      targetSystemId: "sys-b",
      impactType: "critical",
    } as const;
    expect(dependencyCreatedTrigger.contextKey?.({ payload: payload })).toBe("dep-1");
    expect(dependencyUpdatedTrigger.contextKey?.({ payload: payload })).toBe("dep-1");
    expect(dependencyDeletedTrigger.contextKey?.({ payload: payload })).toBe("dep-1");
  });

  it("extracts sourceSystemId as the contextKey on impactPropagated", () => {
    const payload = {
      sourceSystemId: "sys-upstream",
      affectedSystems: [
        { systemId: "sys-a", previousState: null, newState: "degraded" as const },
      ],
      timestamp: "2026-05-29T12:00:00Z",
    };
    expect(dependencyImpactPropagatedTrigger.contextKey?.({ payload: payload })).toBe(
      "sys-upstream",
    );
  });

  it("requires affectedSystems on the impactPropagated payload", () => {
    const ok = triggerPayloadSchema({ trigger: dependencyImpactPropagatedTrigger }).safeParse({
      sourceSystemId: "sys-1",
      affectedSystems: [],
      timestamp: "2026-05-29T12:00:00Z",
    });
    expect(ok.success).toBe(true);

    const bad = triggerPayloadSchema({ trigger: dependencyImpactPropagatedTrigger }).safeParse({
      sourceSystemId: "sys-1",
      timestamp: "2026-05-29T12:00:00Z",
    });
    expect(bad.success).toBe(false);
  });

  it("rejects edge-lifecycle payloads missing required fields", () => {
    const bad = triggerPayloadSchema({ trigger: dependencyCreatedTrigger }).safeParse({
      dependencyId: "dep-1",
      sourceSystemId: "sys-a",
    });
    expect(bad.success).toBe(false);
  });
});

describe("dependencyArtifactType", () => {
  it("validates the canonical edge shape", () => {
    const ok = dependencyArtifactType.schema.safeValidate({
      dependencyId: "dep-1",
      sourceSystemId: "sys-a",
      targetSystemId: "sys-b",
      impactType: "critical",
    });
    expect(ok.success).toBe(true);

    // The artifact schema now uses the canonical ImpactType enum, so a
    // value outside it is rejected.
    const bad = dependencyArtifactType.schema.safeValidate({
      dependencyId: "dep-1",
      sourceSystemId: "sys-a",
      targetSystemId: "sys-b",
      impactType: "soft",
    });
    expect(bad.success).toBe(false);
  });
});

interface FakeDependencyRow {
  id: string;
  sourceSystemId: string;
  targetSystemId: string;
  impactType: string;
  transitive: boolean;
  label: string | null;
}

function makeService(args: {
  createBehavior?:
    | { ok: true; row: FakeDependencyRow }
    | { ok: false; error: string };
  existingForRemove?: FakeDependencyRow;
  deleteResult?: boolean;
}): DependencyService & {
  createMock: ReturnType<typeof mock>;
  deleteMock: ReturnType<typeof mock>;
  getByIdMock: ReturnType<typeof mock>;
} {
  const createMock = mock(async (input: unknown) => {
    if (args.createBehavior && !args.createBehavior.ok) {
      throw new Error(args.createBehavior.error);
    }
    if (args.createBehavior?.ok) return args.createBehavior.row;
    const i = input as { sourceSystemId: string; targetSystemId: string; impactType: string };
    return {
      id: "generated",
      sourceSystemId: i.sourceSystemId,
      targetSystemId: i.targetSystemId,
      impactType: i.impactType,
      transitive: false,
      label: null,
    };
  });
  const deleteMock = mock(async (_id: string) => args.deleteResult ?? true);
  const getByIdMock = mock(async (_id: string) => args.existingForRemove);
  return withInTransactionFake({
    createDependency: createMock,
    deleteDependency: deleteMock,
    getDependencyById: getByIdMock,
    createMock,
    deleteMock,
    getByIdMock,
  }) as unknown as DependencyService & {
    createMock: ReturnType<typeof mock>;
    deleteMock: ReturnType<typeof mock>;
    getByIdMock: ReturnType<typeof mock>;
  };
}

/** The actions over the REAL shared write path, backed by the fake service. */
function actionsOver({
  service,
  emitHook,
  getDependencyEntity = () => undefined,
}: {
  service: DependencyService;
  emitHook: (hook: unknown, payload: unknown) => Promise<void>;
  getDependencyEntity?: Parameters<
    typeof createDependencyLifecycle
  >[0]["getDependencyEntity"];
}) {
  return createDependencyActions({
    service,
    emitHook: emitHook as never,
    lifecycle: createDependencyLifecycle({
      service,
      signalService: { broadcast: async () => {} },
      auth: undefined,
      logger,
      getDependencyEntity,
    }),
  });
}

describe("dependency.create", () => {
  it("creates an edge, fires dependencyCreated, and emits an artifact", async () => {
    const service = makeService({
      createBehavior: {
        ok: true,
        row: {
          id: "dep-1",
          sourceSystemId: "sys-a",
          targetSystemId: "sys-b",
          impactType: "critical",
          transitive: false,
          label: null,
        },
      },
    });
    const emitHook = mock(async (_hook: unknown, _payload: unknown) => {});
    // The action now drives the create through `handle.mutate({ id, apply })`:
    // it pre-generates the dependency id (keying the handle), runs `apply()`
    // (the real `createDependency`), and the handle records the resulting
    // reactive state.
    const mutateCalls: Array<{ id: string; next: unknown }> = [];
    const getDependencyEntity = () =>
      ({
        kind: "dependency-edge",
        async mutate(input: {
          id: string;
          apply: () => Promise<unknown>;
        }) {
          const next = await input.apply();
          mutateCalls.push({ id: input.id, next });
          return next;
        },
      }) as never;
    const [create] = actionsOver({ service, emitHook, getDependencyEntity });

    const result = await create!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        sourceSystemId: "sys-a",
        targetSystemId: "sys-b",
        impactType: "critical",
        transitive: false,
      } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.externalId).toBe("dep-1");
    expect((result.artifact as { dependencyId: string }).dependencyId).toBe("dep-1");
    // The old `dependencyCreated` hook emission was replaced by driving the
    // create through the reactive `dependency-edge` entity via `handle.mutate`
    // (§10.5): the handle is keyed by the pre-generated dependency id, and
    // `apply` returns the resulting reactive state.
    expect(emitHook).not.toHaveBeenCalled();
    expect(mutateCalls).toHaveLength(1);
    // The id keying the handle is the pre-generated id passed into the
    // service create (server-owned uuid), not asserted to a literal here.
    expect(typeof mutateCalls[0]!.id).toBe("string");
    expect(mutateCalls[0]!.next).toEqual({
      sourceSystemId: "sys-a",
      targetSystemId: "sys-b",
      impactType: "critical",
      transitive: false,
    });
    // The create was driven with the pre-generated id as its second arg.
    expect(service.createMock).toHaveBeenCalledTimes(1);
    expect(service.createMock.mock.calls[0]![1]).toBe(mutateCalls[0]!.id);
  });

  it("returns a failure when service.createDependency throws (e.g. cycle detected)", async () => {
    const service = makeService({
      createBehavior: {
        ok: false,
        error: "Cannot create dependency: would form a circular chain: a → b → a",
      },
    });
    const emitHook = mock(async (_hook: unknown, _payload: unknown) => {});
    const [create] = actionsOver({ service, emitHook });

    const result = await create!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        sourceSystemId: "a",
        targetSystemId: "b",
        impactType: "soft",
      } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/circular chain/);
    expect(emitHook).not.toHaveBeenCalled();
  });
});

describe("dependency.remove", () => {
  it("removes an edge, fires dependencyDeleted, and emits an artifact reflecting the removed edge", async () => {
    const service = makeService({
      existingForRemove: {
        id: "dep-1",
        sourceSystemId: "sys-a",
        targetSystemId: "sys-b",
        impactType: "critical",
        transitive: false,
        label: null,
      },
      deleteResult: true,
    });
    const emitHook = mock(async (_hook: unknown, _payload: unknown) => {});
    // The action now drives the delete through `handle.remove({ id, apply })`:
    // it runs `apply()` (the real `deleteDependency`) and the handle records
    // the tombstoned id.
    const removeCalls: string[] = [];
    const getDependencyEntity = () =>
      ({
        kind: "dependency-edge",
        async remove(input: { id: string; apply: () => Promise<void> }) {
          await input.apply();
          removeCalls.push(input.id);
        },
      }) as never;
    const [, remove] = actionsOver({ service, emitHook, getDependencyEntity });

    const result = await remove!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { dependencyId: "dep-1" } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.externalId).toBe("dep-1");
    // The old `dependencyDeleted` hook emission was replaced by driving the
    // tombstone through the reactive `dependency-edge` entity via
    // `handle.remove` (§10.5). The real delete ran inside `apply`.
    expect(emitHook).not.toHaveBeenCalled();
    expect(service.deleteMock).toHaveBeenCalledTimes(1);
    expect(removeCalls).toEqual(["dep-1"]);
  });

  it("returns failure if the dependency does not exist", async () => {
    const service = makeService({ existingForRemove: undefined });
    const emitHook = mock(async (_hook: unknown, _payload: unknown) => {});
    const [, remove] = actionsOver({ service, emitHook });

    const result = await remove!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { dependencyId: "missing" } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/no longer exists/);
    expect(emitHook).not.toHaveBeenCalled();
  });

  it("returns failure if delete returns false (race-deleted)", async () => {
    const service = makeService({
      existingForRemove: {
        id: "dep-1",
        sourceSystemId: "sys-a",
        targetSystemId: "sys-b",
        impactType: "critical",
        transitive: false,
        label: null,
      },
      deleteResult: false,
    });
    const emitHook = mock(async (_hook: unknown, _payload: unknown) => {});
    const [, remove] = actionsOver({ service, emitHook });

    const result = await remove!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { dependencyId: "dep-1" } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/This dependency no longer exists/);
    expect(emitHook).not.toHaveBeenCalled();
  });
});

// ─── dry runs ──────────────────────────────────────────────────────────

function dryRunDeps(args: {
  knownSystems: string[];
  upstream?: Array<{ targetSystemId: string }>;
  cycle?: string[];
  existing?: FakeDependencyRow;
}) {
  const createDependency = mock(async () => ({}));
  const deleteDependency = mock(async () => true);
  const service = {
    createDependency,
    deleteDependency,
    getDependencies: mock(async () => args.upstream ?? []),
    detectCycle: mock(async () => args.cycle),
    getDependencyById: mock(async () => args.existing),
  } as unknown as DependencyService;
  const getSystem = mock(async ({ systemId }: { systemId: string }) =>
    args.knownSystems.includes(systemId) ? { id: systemId, name: `Name of ${systemId}` } : undefined,
  );
  const rpcClient = stubRpcClient({
    forPlugin: () => ({ getSystem }),
  });
  const actions = actionsOver({ service, emitHook: async () => {} });
  return { actions, createDependency, deleteDependency, rpcClient };
}

const createConfig = {
  sourceSystemId: "sys-a",
  targetSystemId: "sys-b",
  impactType: "critical",
  transitive: false,
} as never;

describe("dependency.create dry run", () => {
  it("reports the edge it would add and writes nothing", async () => {
    const { actions, createDependency, rpcClient } = dryRunDeps({
      knownSystems: ["sys-a", "sys-b"],
    });
    const result = await actions[0]!.dryRun!({
      ...ctxBase,
      rpcClient,
      consumedArtifacts: {},
      config: createConfig,
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("Name of sys-a depends on Name of sys-b");
    expect(result.dryRun?.payload).toEqual({
      sourceSystemId: "sys-a",
      targetSystemId: "sys-b",
      impactType: "critical",
      transitive: false,
      label: undefined,
      healthCheckRules: [],
    });
    expect(createDependency).not.toHaveBeenCalled();
  });

  it("reports every problem: missing systems", async () => {
    const { actions, createDependency, rpcClient } = dryRunDeps({
      knownSystems: [],
    });
    const result = await actions[0]!.dryRun!({
      ...ctxBase,
      rpcClient,
      consumedArtifacts: {},
      config: createConfig,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("The source system was not found");
    expect(result.error).toContain("The target system was not found");
    expect(createDependency).not.toHaveBeenCalled();
  });

  it("reports a duplicate edge and a cycle", async () => {
    const duplicate = dryRunDeps({
      knownSystems: ["sys-a", "sys-b"],
      upstream: [{ targetSystemId: "sys-b" }],
    });
    const dup = await duplicate.actions[0]!.dryRun!({
      ...ctxBase,
      rpcClient: duplicate.rpcClient,
      consumedArtifacts: {},
      config: createConfig,
    });
    expect(dup.error).toContain("already exists");

    const cyclic = dryRunDeps({
      knownSystems: ["sys-a", "sys-b"],
      cycle: ["sys-a", "sys-b", "sys-a"],
    });
    const cyc = await cyclic.actions[0]!.dryRun!({
      ...ctxBase,
      rpcClient: cyclic.rpcClient,
      consumedArtifacts: {},
      config: createConfig,
    });
    expect(cyc.error).toContain("circular chain");
  });
});

describe("dependency.remove dry run", () => {
  const row: FakeDependencyRow = {
    id: "dep-1",
    sourceSystemId: "sys-a",
    targetSystemId: "sys-b",
    impactType: "critical",
    transitive: false,
    label: null,
  };

  it("reports the edge it would delete without deleting", async () => {
    const { actions, deleteDependency, rpcClient } = dryRunDeps({
      knownSystems: [],
      existing: row,
    });
    const result = await actions[1]!.dryRun!({
      ...ctxBase,
      rpcClient,
      consumedArtifacts: {},
      config: { dependencyId: "dep-1" } as never,
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.payload).toEqual({
      before: {
        dependencyId: "dep-1",
        sourceSystemId: "sys-a",
        targetSystemId: "sys-b",
        impactType: "critical",
      },
      after: null,
    });
    expect(deleteDependency).not.toHaveBeenCalled();
  });

  it("reports a missing dependency", async () => {
    const { actions, deleteDependency, rpcClient } = dryRunDeps({
      knownSystems: [],
    });
    const result = await actions[1]!.dryRun!({
      ...ctxBase,
      rpcClient,
      consumedArtifacts: {},
      config: { dependencyId: "nope" } as never,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("This dependency no longer exists.");
    expect(deleteDependency).not.toHaveBeenCalled();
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

describe("dependency actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const [create, remove] = createDependencyActions({} as never);
    const cases = [
      { schema: create!.config.schema, fields: ["sourceSystemId", "targetSystemId", "impactType", "transitive"] },
      { schema: remove!.config.schema, fields: ["dependencyId"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});

describe("dependency steps are held to the service account's access", () => {
  const run = async (
    index: 0 | 1,
    runAsAccess: ReturnType<typeof fakeRunAsAccess> | undefined,
  ) => {
    const service = Object.assign(
      makeService({
        existingForRemove: {
          id: "dep-1",
          sourceSystemId: "sys-a",
          targetSystemId: "sys-b",
          impactType: "critical",
        } as FakeDependencyRow,
      }),
      { getDependencies: async () => [], detectCycle: async () => {} },
    );
    const actions = actionsOver({ service, emitHook: async () => {} });
    const { rpcClient } = dryRunDeps({ knownSystems: ["sys-a", "sys-b"] });
    const context = {
      ...ctxBase,
      runAsAccess,
      rpcClient,
      consumedArtifacts: {},
      config: index === 0 ? createConfig : ({ dependencyId: "dep-1" } as never),
    };
    const dryRun = await actions[index]!.dryRun!(context);
    const result = await actions[index]!.execute(context);
    return {
      dryRun: dryRun.ok,
      ok: result.ok,
      text: `${dryRun.error} ${result.error}`,
      writes:
        service.createMock.mock.calls.length +
        service.deleteMock.mock.calls.length,
    };
  };
  const team = (roles: Record<string, "read" | "manage">) =>
    fakeRunAsAccess({ accessRules: [], roles });

  it("creates with a role on both systems, and not with one", async () => {
    const both = await run(
      0,
      team({ "catalog.system:sys-a": "manage", "catalog.system:sys-b": "manage" }),
    );
    expect(both.dryRun).toBe(true);
    expect(both.writes).toBe(1);
    for (const access of [
      undefined,
      team({ "catalog.system:sys-a": "manage" }),
      team({ "catalog.system:sys-a": "manage", "catalog.system:sys-b": "read" }),
      fakeRunAsAccess({ accessRules: ["dependency.dependency.manage"] }),
    ]) {
      const refused = await run(0, access);
      expect(refused).toMatchObject({ dryRun: false, ok: false, writes: 0 });
    }
  });

  it("removes with a role on the dependency only", async () => {
    const allowed = await run(1, team({ "dependency.dependency:dep-1": "manage" }));
    expect(allowed).toMatchObject({ dryRun: true, ok: true, writes: 1 });
    for (const access of [
      undefined,
      team({ "dependency.dependency:dep-1": "read" }),
      team({ "dependency.dependency:dep-2": "manage" }),
    ]) {
      const refused = await run(1, access);
      expect(refused).toMatchObject({ dryRun: false, ok: false, writes: 0 });
      expect(refused.text).not.toContain("sys-a");
    }
  });
});

describe("dependency.impact_propagated", () => {
  it("is about every system it names, not only the source", () => {
    const requires = dependencyImpactPropagatedTrigger.reads!({
      payload: {
        sourceSystemId: "sys-a",
        affectedSystems: [{ systemId: "sys-b", previousState: null, newState: null }],
        timestamp: new Date().toISOString(),
      },
    });
    expect(requires.flatMap(({ ids }) => ids)).toEqual(["sys-a", "sys-b"]);
  });
});
