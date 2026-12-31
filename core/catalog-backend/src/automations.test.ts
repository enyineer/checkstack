/**
 * Behavior tests for the catalog automation triggers + actions.
 *
 * The triggers are dataclasses (id, payloadSchema, hook, contextKey),
 * so we lock down their payload validation + contextKey extraction.
 * The `update_metadata` action carries the real behavior: shallow
 * merge vs. replace, cache invalidation, hook emission, the
 * "missing system" failure path, and the "race-deleted mid-update"
 * failure path.
 */
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, expect, it, mock } from "bun:test";
import { coreHooks } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";

import {
  SYSTEM_GONE_MESSAGE,
  SYSTEM_MANAGED_IN_GIT_MESSAGE,
  catalogTriggers,
  createCatalogActions,
  systemCreatedTrigger,
  systemDeletedTrigger,
  systemRecordArtifactType,
  systemUpdatedTrigger,
} from "./automations";
import type { EntityService } from "./services/entity-service";
import type { CatalogWriteService } from "./services/catalog-writes";
import type { createCatalogCache } from "./cache";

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

// ─── Triggers ──────────────────────────────────────────────────────────

describe("catalog triggers", () => {
  it("exposes three triggers in a stable order", () => {
    expect(catalogTriggers).toHaveLength(3);
    expect(catalogTriggers[0]).toBe(
      systemCreatedTrigger as (typeof catalogTriggers)[number],
    );
    expect(catalogTriggers[1]).toBe(
      systemUpdatedTrigger as (typeof catalogTriggers)[number],
    );
    expect(catalogTriggers[2]).toBe(
      systemDeletedTrigger as (typeof catalogTriggers)[number],
    );
  });

  it("validates the systemCreated payload + extracts systemId as contextKey", () => {
    const payload = { systemId: "sys-1", systemName: "API" };
    const parsed = systemCreatedTrigger.payloadSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    expect(systemCreatedTrigger.contextKey?.({ payload: payload })).toBe("sys-1");
    // Entity-driven: fired by the `catalog-system` entity's changes (its
    // `when`), so a trigger spec carries no hook or setup of its own.
    expect(systemCreatedTrigger.id).toBe("created");
  });

  it("requires changedFields on the systemUpdated payload", () => {
    const ok = systemUpdatedTrigger.payloadSchema.safeParse({
      systemId: "sys-1",
      systemName: "API",
      changedFields: ["metadata"],
    });
    expect(ok.success).toBe(true);

    const bad = systemUpdatedTrigger.payloadSchema.safeParse({
      systemId: "sys-1",
      systemName: "API",
    });
    expect(bad.success).toBe(false);

    const badEnum = systemUpdatedTrigger.payloadSchema.safeParse({
      systemId: "sys-1",
      systemName: "API",
      changedFields: ["unknown_field"],
    });
    expect(badEnum.success).toBe(false);
  });

  it("accepts an optional systemName on the systemDeleted payload", () => {
    const withName = systemDeletedTrigger.payloadSchema.safeParse({
      systemId: "sys-1",
      systemName: "API",
    });
    const withoutName = systemDeletedTrigger.payloadSchema.safeParse({
      systemId: "sys-1",
    });
    expect(withName.success).toBe(true);
    expect(withoutName.success).toBe(true);
  });
});

// ─── Artifact type ─────────────────────────────────────────────────────

describe("systemRecordArtifactType", () => {
  it("validates the canonical artifact shape", () => {
    const ok = systemRecordArtifactType.schema.safeValidate({
      systemId: "sys-1",
      systemName: "API",
      metadata: { tier: "gold" },
    });
    expect(ok.success).toBe(true);
  });

  it("rejects when metadata is missing", () => {
    const bad = systemRecordArtifactType.schema.safeValidate({
      systemId: "sys-1",
      systemName: "API",
    });
    expect(bad.success).toBe(false);
  });
});

// ─── Action: system.update_metadata ────────────────────────────────────

interface FakeSystemRow {
  id: string;
  name: string;
  description?: string | null;
  metadata: Record<string, unknown> | null;
}

interface ActionFixture {
  service: EntityService;
  cache: ReturnType<typeof createCatalogCache>;
  mutateMock: ReturnType<typeof mock>;
  /** Reactive states returned by each `apply()` the action drove. */
  mutateResults: unknown[];
  getSystemEntity: () => never;
  updateSystemMock: ReturnType<typeof mock>;
  getSystemMock: ReturnType<typeof mock>;
  invalidateTopologyMock: ReturnType<typeof mock>;
  isManagedInGit: (systemId: string) => Promise<boolean>;
  broadcastChanged: ReturnType<typeof mock<CatalogWriteService["broadcastChanged"]>>;
  /** The transaction handle `inTransaction` hands to the action. */
  tx: { name: string };
  /** The tx each `updateSystem` ran in (undefined outside a transaction). */
  updateTx: unknown[];
}

function makeFixture(args: {
  initialRow: FakeSystemRow | undefined;
  /**
   * If set, updateSystem returns this value instead of the merged
   * row. Use `{ value: undefined }` to simulate a race-deleted row.
   * Omit to get the default "merge + return updated row" behavior.
   */
  updateResult?: { value: FakeSystemRow | undefined };
  managedInGit?: boolean;
}): ActionFixture {
  let row = args.initialRow ? { ...args.initialRow } : undefined;
  const getSystemMock = mock(async (_id: string) => row);
  const tx = { name: "tx" };
  let activeTx: { name: string } | undefined;
  const updateTx: unknown[] = [];
  const updateSystemMock = mock(
    async (id: string, data: { metadata?: Record<string, unknown> }) => {
      updateTx.push(activeTx);
      if (args.updateResult) return args.updateResult.value;
      if (row) {
        row = { ...row, metadata: data.metadata ?? row.metadata };
        return row;
      }
      return undefined;
    },
  );
  const service = {
    getSystem: getSystemMock,
    updateSystem: updateSystemMock,
    updateSystemMetadata: async ({
      id,
      next,
    }: Parameters<EntityService["updateSystemMetadata"]>[0]) =>
      updateSystemMock(id, { metadata: next(row?.metadata ?? {}) }),
    inTransaction: async ({
      run,
    }: {
      run: (a: { tx: unknown; store: unknown }) => Promise<unknown>;
    }) => {
      activeTx = tx;
      try {
        return await run({ tx, store: service });
      } finally {
        activeTx = undefined;
      }
    },
  } as unknown as EntityService;

  const invalidateTopologyMock = mock(async () => {});
  const cache = {
    invalidateTopology: invalidateTopologyMock,
    // Other cache methods aren't exercised by the action; cast to the
    // full shape so the factory's deps typecheck.
    invalidateContacts: mock(async () => {}),
  } as unknown as ReturnType<typeof createCatalogCache>;

  // The action now drives its write through `handle.mutate({ id, apply })`:
  // it runs `apply()` (the real `updateSystem`) once and records the id + the
  // resulting reactive state, mirroring the framework handle.
  const mutateResults: unknown[] = [];
  const mutateMock = mock(
    async (input: {
      id: string;
      opts?: { runId?: string };
      apply: () => Promise<unknown>;
    }) => {
      const next = await input.apply();
      mutateResults.push(next);
      return next;
    },
  );
  const getSystemEntity = () =>
    ({ kind: "catalog-system", mutate: mutateMock }) as never;

  return {
    service,
    cache,
    mutateMock,
    mutateResults,
    getSystemEntity,
    isManagedInGit: async () => args.managedInGit === true,
    broadcastChanged: mock(async () => {}),
    updateSystemMock,
    getSystemMock,
    invalidateTopologyMock,
    tx,
    updateTx,
  };
}

describe("catalog.system.update_metadata", () => {
  it("shallow-merges by default and preserves untouched keys", async () => {
    const fx = makeFixture({
      initialRow: {
        id: "sys-1",
        name: "API",
        metadata: { tier: "gold", region: "eu-central-1" },
      },
    });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    });

    const result = await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "merge",
        metadata: { tier: "platinum", owner: "platform" },
      } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as {
      metadata: Record<string, unknown>;
    };
    expect(artifact.metadata).toEqual({
      tier: "platinum",
      region: "eu-central-1",
      owner: "platform",
    });

    // Service was called with the merged metadata, not the partial config.
    expect(fx.updateSystemMock).toHaveBeenCalledTimes(1);
    const updateCall = fx.updateSystemMock.mock.calls[0]!;
    expect(updateCall[0]).toBe("sys-1");
    expect((updateCall[1] as { metadata: Record<string, unknown> }).metadata)
      .toEqual({
        tier: "platinum",
        region: "eu-central-1",
        owner: "platform",
      });

    expect(fx.invalidateTopologyMock).toHaveBeenCalledTimes(1);
    expect(fx.broadcastChanged.mock.calls).toEqual([
      [{ entity: "system", action: "updated", id: "sys-1" }],
    ]);
    // The old `systemUpdated` hook emission was replaced by driving the edit
    // through the reactive `catalog-system` entity via `handle.mutate` (§10.4):
    // the handle is keyed by system id, and `apply` returns the resulting
    // reactive state.
    expect(fx.mutateMock).toHaveBeenCalledTimes(1);
    const mutateCall = fx.mutateMock.mock.calls[0]![0] as { id: string };
    expect(mutateCall.id).toBe("sys-1");
    expect(fx.mutateResults[0]).toEqual({
      name: "API",
      description: null,
      metadata: {
        tier: "platinum",
        region: "eu-central-1",
        owner: "platform",
      },
    });
  });

  it("announces core.resource.updated (metadata) after the write, and nothing when it fails", async () => {
    const emitHook = mock(() => Promise.resolve());
    const fx = makeFixture({
      initialRow: { id: "sys-1", name: "API", metadata: {} },
    });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
      emitHook: emitHook as never,
    });
    await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", strategy: "merge", metadata: { a: 1 } } as never,
    });
    expect(emitHook).toHaveBeenCalledTimes(1);
    // Recorded through the SAME transaction the write ran in.
    expect(emitHook).toHaveBeenCalledWith({
      hook: coreHooks.resourceUpdated,
      payload: {
        resourceType: catalogResourceTypes.system,
        ids: ["sys-1"],
        changedFields: ["metadata"],
      },
      tx: fx.tx,
    });
    expect(fx.updateTx).toEqual([fx.tx]);

    const missing = makeFixture({ initialRow: undefined });
    const emitMissing = mock(() => Promise.resolve());
    const [failing] = createCatalogActions({
      entityService: missing.service,
      cache: missing.cache,
      getSystemEntity: missing.getSystemEntity,
      isManagedInGit: missing.isManagedInGit,
      broadcastChanged: missing.broadcastChanged,
      emitHook: emitMissing as never,
    });
    const failed = await failing!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "nope", strategy: "merge", metadata: { a: 1 } } as never,
    });
    expect(failed.ok).toBe(false);
    expect(emitMissing).not.toHaveBeenCalled();
  });

  // Fix 3 (security): the action resolves config (including `metadata` values)
  // against the run scope, which can contain run-resolved secrets. It MUST pass
  // `opts: { runId }` into the entity write so the framework handle masks any
  // such secret in the `entity_transitions` rows + the cluster-wide
  // `ENTITY_CHANGED` (the masking itself is proven end-to-end in
  // automation-backend's mutate-handle masking test).
  it("forwards the dispatch runId to handle.mutate (secret-masking choke point)", async () => {
    const fx = makeFixture({
      initialRow: { id: "sys-1", name: "API", metadata: {} },
    });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    });

    await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "merge",
        metadata: { token: "resolved-secret-value" },
      } as never,
    });

    expect(fx.mutateMock).toHaveBeenCalledTimes(1);
    const mutateCall = fx.mutateMock.mock.calls[0]![0] as {
      opts?: { runId?: string };
    };
    expect(mutateCall.opts?.runId).toBe("run-1");
  });

  it("replaces the whole metadata object when strategy=replace", async () => {
    const fx = makeFixture({
      initialRow: {
        id: "sys-1",
        name: "API",
        metadata: { tier: "gold", region: "eu-central-1" },
      },
    });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    });

    const result = await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "replace",
        metadata: { owner: "platform" },
      } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as {
      metadata: Record<string, unknown>;
    };
    expect(artifact.metadata).toEqual({ owner: "platform" });

    const updateCall = fx.updateSystemMock.mock.calls[0]!;
    expect((updateCall[1] as { metadata: Record<string, unknown> }).metadata)
      .toEqual({ owner: "platform" });
  });

  it("treats a null existing metadata as an empty object when merging", async () => {
    const fx = makeFixture({
      initialRow: {
        id: "sys-1",
        name: "API",
        metadata: null,
      },
    });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    });

    const result = await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "merge",
        metadata: { tier: "gold" },
      } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as {
      metadata: Record<string, unknown>;
    };
    expect(artifact.metadata).toEqual({ tier: "gold" });
  });

  it("returns failure when the target system does not exist", async () => {
    const fx = makeFixture({ initialRow: undefined });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    });

    const result = await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "missing",
        strategy: "merge",
        metadata: { tier: "gold" },
      } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe(SYSTEM_GONE_MESSAGE);
    expect(fx.updateSystemMock).not.toHaveBeenCalled();
    expect(fx.invalidateTopologyMock).not.toHaveBeenCalled();
    // The probe failed, so no entity write was driven.
    expect(fx.mutateMock).not.toHaveBeenCalled();
  });

  it("returns failure if updateSystem returns undefined (race-deleted mid-update)", async () => {
    const fx = makeFixture({
      initialRow: {
        id: "sys-1",
        name: "API",
        metadata: {},
      },
      // Simulate a race: getSystem found the row, but updateSystem
      // returned `undefined` (the row was deleted between the two
      // queries).
      updateResult: { value: undefined },
    });
    const [action] = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    });

    const result = await action!.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "merge",
        metadata: { tier: "gold" },
      } as never,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/This system no longer exists/);
    expect(fx.invalidateTopologyMock).not.toHaveBeenCalled();
    // The probe found the row, so the write was driven — but `apply` fell
    // back to the pre-write state, so the framework handle would diff it as a
    // no-op (no spurious `catalog.updated`). The action still reports failure.
    expect(fx.mutateMock).toHaveBeenCalledTimes(1);
    expect(fx.mutateResults[0]).toEqual({
      name: "API",
      description: null,
      metadata: {},
    });
  });
});

describe("catalog.system.update_metadata on a system managed in Git", () => {
  it("changes nothing and says where to change it", async () => {
    const fx = makeFixture({
      initialRow: { id: "sys-1", name: "API", metadata: { tier: "gold" } },
      managedInGit: true,
    });
    const action = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    })[0]!;
    const context = {
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "sys-1", strategy: "merge", metadata: { a: 1 } } as never,
    };
    for (const result of [await action.dryRun!(context), await action.execute(context)]) {
      expect(result).toMatchObject({ ok: false, error: SYSTEM_MANAGED_IN_GIT_MESSAGE });
    }
    expect(fx.updateSystemMock).not.toHaveBeenCalled();
  });
});

describe("catalog.system.update_metadata dry run", () => {
  const build = (fx: ActionFixture) =>
    createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    })[0]!;

  it("reports the metadata diff and writes nothing", async () => {
    const fx = makeFixture({
      initialRow: { id: "sys-1", name: "API", metadata: { tier: "gold", a: 1 } },
    });
    const action = build(fx);
    expect(typeof action.dryRun).toBe("function");

    const result = await action.dryRun!({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "merge",
        metadata: { tier: "platinum" },
      } as never,
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("API");
    expect(result.dryRun?.payload).toEqual({
      systemId: "sys-1",
      systemName: "API",
      strategy: "merge",
      before: { tier: "gold", a: 1 },
      after: { tier: "platinum", a: 1 },
    });
    expect(fx.updateSystemMock).not.toHaveBeenCalled();
    expect(fx.mutateMock).not.toHaveBeenCalled();
    expect(fx.invalidateTopologyMock).not.toHaveBeenCalled();
  });

  it("shows the replaced metadata for the replace strategy", async () => {
    const fx = makeFixture({
      initialRow: { id: "sys-1", name: "API", metadata: { tier: "gold" } },
    });
    const result = await build(fx).dryRun!({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        systemId: "sys-1",
        strategy: "replace",
        metadata: { owner: "x" },
      } as never,
    });
    expect((result.dryRun?.payload as { after: unknown }).after).toEqual({
      owner: "x",
    });
  });

  it("reports a missing system as a problem", async () => {
    const fx = makeFixture({ initialRow: undefined });
    const result = await build(fx).dryRun!({
      ...ctxBase,
      consumedArtifacts: {},
      config: { systemId: "nope", strategy: "merge", metadata: {} } as never,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe(SYSTEM_GONE_MESSAGE);
    expect(fx.updateSystemMock).not.toHaveBeenCalled();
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

describe("catalog actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const [updateMetadata] = createCatalogActions({} as never);
    const cases = [
      { schema: updateMetadata!.config.schema, fields: ["systemId", "strategy", "metadata"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});

describe("update_metadata is held to the service account's access", () => {
  const run = async (runAsAccess: ReturnType<typeof fakeRunAsAccess> | undefined) => {
    const row = { id: "sys-1", name: "API", metadata: { tier: "gold" } };
    const fx = makeFixture({ initialRow: row });
    const action = createCatalogActions({
      entityService: fx.service,
      cache: fx.cache,
      getSystemEntity: fx.getSystemEntity,
      isManagedInGit: fx.isManagedInGit,
      broadcastChanged: fx.broadcastChanged,
    })[0]!;
    const context = {
      ...ctxBase,
      runAsAccess,
      consumedArtifacts: {},
      config: { systemId: "sys-1", strategy: "merge", metadata: { a: 1 } } as never,
    };
    const dryRun = await action.dryRun!(context);
    const result = await action.execute(context);
    return {
      ok: [dryRun.ok, result.ok],
      text: JSON.stringify([dryRun, result]),
      writes: fx.updateSystemMock.mock.calls.length,
    };
  };

  it("writes with the rule or a team role on the system", async () => {
    for (const access of [
      fakeRunAsAccess({ accessRules: ["catalog.system.manage"] }),
      fakeRunAsAccess({ accessRules: [], roles: { "catalog.system:sys-1": "manage" } }),
    ]) {
      expect(await run(access)).toMatchObject({ ok: [true, true], writes: 1 });
    }
  });

  it("neither writes nor shows the system otherwise", async () => {
    for (const access of [
      undefined,
      fakeRunAsAccess({ accessRules: ["catalog.system.read"] }),
      fakeRunAsAccess({ accessRules: [], roles: { "catalog.system:sys-2": "manage" } }),
      fakeRunAsAccess({ privateObjects: ["catalog.system:sys-1"] }),
    ]) {
      const refused = await run(access);
      expect(refused).toMatchObject({ ok: [false, false], writes: 0 });
      expect(refused.text).not.toContain("gold");
    }
  });
});
