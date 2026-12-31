import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { EntityHandle, EntityType } from "@checkstack/automation-backend-api";
import { createEntityKindRegistry } from "@checkstack/gitops-backend";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import type { SignalService } from "@checkstack/signal-common";
import {
  createMockLogger,
  createMockRpcContext,
} from "@checkstack/test-utils-backend";
import {
  catalogGroupEntity,
  catalogSystemEntity,
  type CatalogGroupState,
  type CatalogSystemState,
} from "./catalog-entity";
import {
  systemEnvironmentsExtensionStatic,
  systemGroupsExtensionStatic,
} from "./catalog-gitops-kinds";
import { registerCatalogGitOpsKinds } from "./catalog-gitops-register";
import { createCatalogRouter } from "./router";
import {
  CatalogNameConflictError,
  createCatalogWriteService,
  type CatalogNotificationClient,
  type CatalogWriteStore,
} from "./services/catalog-writes";

/**
 * GitOps parity: a catalog write made by a GitOps reconcile must have EXACTLY
 * the side effects of the same write made through the RPC router (entity
 * write / tombstone, notification resources + parents, cache invalidation,
 * `catalog.changed`, the environment-deleted hook, name uniqueness). Both
 * paths run against the same in-memory fakes and their side-effect logs are
 * compared.
 */

type SystemRow = Awaited<ReturnType<CatalogWriteStore["createSystem"]>>;
type GroupRow = Awaited<ReturnType<CatalogWriteStore["createGroup"]>>;
type EnvironmentRow = Awaited<
  ReturnType<CatalogWriteStore["createEnvironment"]>
>;

const changedPayloadSchema = z.object({
  entity: z.string(),
  action: z.string(),
  id: z.string().optional(),
});
const environmentDeletedPayloadSchema = z.object({
  resourceType: z.string(),
  ids: z.array(z.string()),
});

function fakeHandle<TState extends Record<string, unknown>>({
  type,
  label,
  log,
}: {
  type: EntityType<TState>;
  label: string;
  log: string[];
}): EntityHandle<TState> {
  return {
    kind: type.kind,
    state: type.state,
    mutate: async ({ id, apply }) => {
      const next = await apply();
      log.push(`entity.write:${label}:${id}`);
      return next;
    },
    remove: async ({ id, apply }) => {
      await apply();
      log.push(`entity.tombstone:${label}:${id}`);
    },
    get: async () => undefined,
    getMany: async () => ({}),
    inStateSince: async () => null,
    inStateForMs: async () => 0,
    transitionCount: async () => 0,
  };
}

/** In-memory catalog + recorders for every side effect. */
function createWorld() {
  const log: string[] = [];
  const systems = new Map<string, SystemRow>();
  const groups = new Map<string, GroupRow>();
  const environments = new Map<string, EnvironmentRow>();
  const systemGroups: Array<{ systemId: string; groupId: string }> = [];
  const systemEnvironments: Array<{ systemId: string; environmentId: string }> =
    [];
  let envCounter = 0;
  const now = new Date("2026-01-01T00:00:00Z");

  const groupsPopulated = () =>
    [...groups.values()].map((group) => ({
      ...group,
      systemIds: systemGroups
        .filter((m) => m.groupId === group.id)
        .map((m) => m.systemId),
    }));

  const store: CatalogWriteStore = {
    inTransaction: async ({ run }) =>
      run({ tx: { execute: async () => undefined } as never, store: store as never }),
    getSystem: async (id) => systems.get(id),
    getSystemByName: async (name) =>
      [...systems.values()].find(
        (s) => s.name.toLowerCase() === name.toLowerCase(),
      ),
    createSystem: async (data, id = crypto.randomUUID()) => {
      const row: SystemRow = {
        id,
        name: data.name,
        description: data.description ?? null,
        metadata: data.metadata ?? {},
        createdAt: now,
        updatedAt: now,
      };
      systems.set(id, row);
      return row;
    },
    updateSystem: async (id, data) => {
      const existing = systems.get(id);
      if (!existing) return;
      const row: SystemRow = {
        ...existing,
        ...(data.name === undefined ? {} : { name: data.name }),
        ...(data.description === undefined
          ? {}
          : { description: data.description }),
        ...(data.metadata === undefined ? {} : { metadata: data.metadata }),
      };
      systems.set(id, row);
      return row;
    },
    deleteSystem: async (id) => systems.delete(id),
    getGroups: async () => groupsPopulated(),
    getEnvironmentsForSystem: async (systemId) =>
      systemEnvironments.filter((link) => link.systemId === systemId),
    createGroup: async (data, id = crypto.randomUUID()) => {
      const row: GroupRow = {
        id,
        name: data.name,
        sortOrder: groups.size,
        metadata: data.metadata ?? {},
        createdAt: now,
        updatedAt: now,
      };
      groups.set(id, row);
      return row;
    },
    updateGroup: async (id, data) => {
      const existing = groups.get(id);
      if (!existing) return;
      const row: GroupRow = {
        ...existing,
        ...(data.name === undefined ? {} : { name: data.name }),
        ...(data.metadata === undefined ? {} : { metadata: data.metadata }),
      };
      groups.set(id, row);
      return row;
    },
    deleteGroup: async (id) => groups.delete(id),
    addSystemToGroup: async ({ groupId, systemId }) => {
      if (
        !systemGroups.some(
          (m) => m.groupId === groupId && m.systemId === systemId,
        )
      ) {
        systemGroups.push({ groupId, systemId });
        return true;
      }
      return false;
    },
    removeSystemFromGroup: async ({ groupId, systemId }) => {
      const index = systemGroups.findIndex(
        (m) => m.groupId === groupId && m.systemId === systemId,
      );
      if (index === -1) return false;
      systemGroups.splice(index, 1);
      return true;
    },
    getEnvironment: async (id) => {
      const environment = environments.get(id);
      if (!environment) return;
      return {
        ...environment,
        systemIds: systemEnvironments
          .filter((m) => m.environmentId === id)
          .map((m) => m.systemId),
      };
    },
    createEnvironment: async (data, id = `env-${++envCounter}`) => {
      const row: EnvironmentRow = {
        id,
        name: data.name,
        description: data.description ?? null,
        metadata: data.metadata ?? {},
        isDefault: false,
        createdAt: now,
        updatedAt: now,
      };
      environments.set(id, row);
      return row;
    },
    updateEnvironment: async (id, data) => {
      const existing = environments.get(id);
      if (!existing) return;
      const row: EnvironmentRow = {
        ...existing,
        ...(data.name === undefined ? {} : { name: data.name }),
        ...(data.description === undefined
          ? {}
          : { description: data.description }),
        ...(data.metadata === undefined ? {} : { metadata: data.metadata }),
      };
      environments.set(id, row);
      return row;
    },
    deleteEnvironment: async (id) => environments.delete(id),
    changeSystemEnvironments: async () => {
      throw new Error("a declarative sync sets the whole list");
    },
    setSystemEnvironments: async ({ systemId, environmentIds }) => {
      for (let i = systemEnvironments.length - 1; i >= 0; i--) {
        if (systemEnvironments[i]?.systemId === systemId) {
          systemEnvironments.splice(i, 1);
        }
      }
      for (const environmentId of environmentIds) {
        systemEnvironments.push({ systemId, environmentId });
      }
      return true;
    },
    reorderGroups: async () => {},
    setDefaultEnvironment: async ({ environmentId }) => ({
      found: true,
      defaultEnvironmentId: environmentId,
      changedIds: environmentId ? [environmentId] : [],
    }),
  };

  const notificationClient: CatalogNotificationClient = {
    upsertNotificationResource: async ({ targetTypeId, resource }) => {
      log.push(
        `notification.upsert:${targetTypeId}:${resource.resourceKey}:${resource.displayLabel}`,
      );
      return { success: true };
    },
    removeNotificationResource: async ({ targetTypeId, resourceKey }) => {
      log.push(`notification.remove:${targetTypeId}:${resourceKey}`);
      return { removedFollows: 0 };
    },
    setNotificationResourceParents: async ({ childResourceKey, parents }) => {
      log.push(
        `notification.parents:${childResourceKey}:[${parents
          .map((p) => p.parentResourceKey)
          .join(",")}]`,
      );
      return { success: true };
    },
  };

  const signalService: Pick<SignalService, "broadcast"> = {
    broadcast: async ({ signal, payload }) => {
      const parsed = changedPayloadSchema.parse(payload);
      log.push(
        `signal:${signal.id}:${parsed.entity}:${parsed.action}:${parsed.id ?? ""}`,
      );
    },
  };

  const emitHook: EmitHookFn = async ({ hook, payload }) => {
    const parsed = environmentDeletedPayloadSchema.parse(payload);
    log.push(`hook:${hook.id}:${parsed.ids.join(",")}`);
  };

  const cache = {
    invalidateTopology: async () => {
      log.push("cache.topology");
      return 0;
    },
    invalidateContacts: async (systemId: string) => {
      log.push(`cache.contacts:${systemId}`);
    },
  };

  const systemEntity = fakeHandle<CatalogSystemState>({
    type: catalogSystemEntity,
    label: "system",
    log,
  });
  const groupEntity = fakeHandle<CatalogGroupState>({
    type: catalogGroupEntity,
    label: "group",
    log,
  });
  const logger = createMockLogger() as Logger;

  const writes = createCatalogWriteService({
    store,
    authClient: { keepChildrenPrivate: async () => {} },
    notificationClient,
    cache,
    logger,
    signalService,
    getSystemEntity: () => systemEntity,
    getGroupEntity: () => groupEntity,
    getEmitHook: () => emitHook,
  });

  // RPC path: the router, wired to the same write service.
  const router = createCatalogRouter({
    // Only the router's READ handlers touch the database; the writes under
    // test all go through `catalogWrites`.
    database: {} as never,
    notificationClient: {} as never,
    authClient: {} as never,
    pluginId: "catalog",
    cache: { scope: {} } as never,
    logger,
    catalogWrites: writes,
  });
  // Team grants released after a delete: by the RPC middleware (the
  // procedure's declared `deletes`) and by the GitOps kind registry.
  const grantReleaser = {
    deleteObjectRelations: async ({
      objectType,
      objectId,
    }: {
      objectType: string;
      objectId: string;
    }) => {
      log.push(`grants.release:${objectType}:${objectId}`);
    },
  };
  const rpcContext = () => {
    const base = createMockRpcContext({
      user: {
        type: "user" as const,
        id: "admin",
        accessRules: ["*"],
        roles: ["admin"],
      },
      emitHook,
    });
    return {
      ...base,
      auth: { ...base.auth, deleteObjectRelations: grantReleaser.deleteObjectRelations },
    };
  };

  // GitOps path: the real kind registry, with the catalog kinds registered.
  const kindRegistry = createEntityKindRegistry();
  kindRegistry.bindGrantReleaser(grantReleaser);
  registerCatalogGitOpsKinds({
    kindRegistry,
    getWrites: () => writes,
    getReads: () => ({
      getGroupsForSystem: async (systemId) =>
        systemGroups.filter((m) => m.systemId === systemId),
    }),
  });

  const refs = new Map<string, string>();
  const reconcileContext: ReconcileContext = {
    logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    resolveEntityRef: async ({ kind, entityName }) =>
      refs.get(`${kind}:${entityName}`),
    resolveSecretsBySchema: async ({ value }) => ({ resolved: value, warnings: [] }),
  };

  const kind = (name: string) => {
    const definition = kindRegistry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: name,
    });
    if (!definition) throw new Error(`kind ${name} not registered`);
    return definition;
  };
  const extension = (namespace: string) => {
    const found = kindRegistry
      .getExtensions({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" })
      .find((ext) => ext.namespace === namespace);
    if (!found) throw new Error(`extension ${namespace} not registered`);
    return found;
  };
  const envelope = ({
    kind: kindName,
    name,
    spec = {},
  }: {
    kind: string;
    name: string;
    spec?: Record<string, unknown>;
  }) => ({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: kindName,
    metadata: { name },
    spec,
  });

  const gitops = {
    reconcile: async ({
      kind: kindName,
      name,
      spec,
      existingEntityId,
    }: {
      kind: string;
      name: string;
      spec?: Record<string, unknown>;
      existingEntityId?: string;
    }) =>
      kind(kindName).reconcile({
        entity: envelope({ kind: kindName, name, spec }),
        existingEntityId,
        context: reconcileContext,
      }),
    delete: async ({ kind: kindName, entityId }: { kind: string; entityId: string }) =>
      kind(kindName).delete?.({
        entityName: "x",
        entityId,
        context: reconcileContext,
      }),
    extension: async ({
      namespace,
      systemId,
      refs: entries,
    }: {
      namespace: string;
      systemId: string;
      refs: Array<{ apiVersion: string; kind: string; name: string }>;
    }) =>
      extension(namespace).reconcile({
        entity: envelope({ kind: "System", name: "sys" }),
        extensionSpec: entries,
        entityId: systemId,
        context: reconcileContext,
      }),
  };

  /** Take the log recorded so far (and reset it), with `id` normalized. */
  const take = (ids: Record<string, string> = {}) => {
    const entries = log.splice(0, log.length);
    return entries.map((entry) =>
      Object.entries(ids).reduce(
        (acc, [placeholder, id]) => acc.split(id).join(placeholder),
        entry,
      ),
    );
  };

  return {
    store,
    router,
    rpcContext,
    gitops,
    refs,
    take,
    systems,
    groups,
    systemGroups,
    systemEnvironments,
  };
}

describe("catalog GitOps writes have the same side effects as the API", () => {
  it("System create", async () => {
    const api = createWorld();
    const viaApi = await call(
      api.router.createSystem,
      { name: "Payments" },
      { context: api.rpcContext() },
    );
    const apiLog = api.take({ $ID: viaApi.id });

    const git = createWorld();
    const viaGit = await git.gitops.reconcile({ kind: "System", name: "Payments" });
    const gitLog = git.take({ $ID: viaGit.entityId });

    expect(gitLog).toEqual(apiLog);
    expect(gitLog).toContain("entity.write:system:$ID");
    expect(gitLog).toContain(
      "notification.upsert:catalog.system:$ID:Payments",
    );
    expect(gitLog).toContain("notification.parents:$ID:[]");
    expect(gitLog).toContain("cache.topology");
    expect(gitLog).toContain("signal:catalog.changed:system:created:$ID");
  });

  it("System update (rename)", async () => {
    const run = async (via: "api" | "git") => {
      const world = createWorld();
      await world.store.createSystem({ name: "Old" }, "sys-1");
      world.take();
      if (via === "api") {
        await call(
          world.router.updateSystem,
          { id: "sys-1", data: { name: "New", description: "d", metadata: {} } },
          { context: world.rpcContext() },
        );
      } else {
        await world.gitops.reconcile({
          kind: "System",
          name: "New",
          existingEntityId: "sys-1",
        });
      }
      return world.take();
    };
    const apiLog = await run("api");
    const gitLog = await run("git");
    expect(gitLog).toEqual(apiLog);
    expect(gitLog).toContain("entity.write:system:sys-1");
    expect(gitLog).toContain("notification.upsert:catalog.system:sys-1:New");
    expect(gitLog).toContain("signal:catalog.changed:system:updated:sys-1");
  });

  it("System delete tombstones the entity and cleans up like the API", async () => {
    const run = async (via: "api" | "git") => {
      const world = createWorld();
      await world.store.createSystem({ name: "Gone" }, "sys-1");
      world.take();
      if (via === "api") {
        await call(
          world.router.deleteSystem,
          { id: "sys-1" },
          { context: world.rpcContext() },
        );
      } else {
        await world.gitops.delete({ kind: "System", entityId: "sys-1" });
      }
      expect(world.systems.has("sys-1")).toBe(false);
      return world.take();
    };
    const apiLog = await run("api");
    const gitLog = await run("git");
    expect(gitLog).toEqual(apiLog);
    expect(gitLog).toEqual([
      // The outbox event is recorded INSIDE the delete's transaction
      // (the entity `apply`), before the tombstone and the side effects.
      "hook:core.resource.deleted:sys-1",
      // The caches are dropped first, so whoever reacts to the tombstone
      // reads the catalog without the system.
      "cache.topology",
      "cache.contacts:sys-1",
      "entity.tombstone:system:sys-1",
      "notification.remove:catalog.system:sys-1",
      "signal:catalog.changed:system:deleted:sys-1",
      // N4: the declared `deletes` releases the team grants on both paths.
      "grants.release:catalog.system:sys-1",
    ]);
  });

  it("rejects a System whose name another system already uses", async () => {
    const world = createWorld();
    await world.store.createSystem({ name: "Payments" }, "sys-1");
    world.take();

    const created = world.gitops.reconcile({ kind: "System", name: "payments" });
    await expect(created).rejects.toBeInstanceOf(CatalogNameConflictError);
    await expect(created).rejects.toThrow(
      'A system named "payments" already exists',
    );

    await world.store.createSystem({ name: "Other" }, "sys-2");
    const renamed = world.gitops.reconcile({
      kind: "System",
      name: "Payments",
      existingEntityId: "sys-2",
    });
    await expect(renamed).rejects.toBeInstanceOf(CatalogNameConflictError);
    // Nothing was written and no side effect fired.
    expect(world.take()).toEqual([]);
    expect(world.systems.size).toBe(2);

    // The API path rejects the same clash (as a CONFLICT).
    const api = call(
      world.router.createSystem,
      { name: "PAYMENTS" },
      { context: world.rpcContext() },
    );
    await expect(api).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("System reconcile re-creates a tracked system that no longer exists", async () => {
    const world = createWorld();
    const result = await world.gitops.reconcile({
      kind: "System",
      name: "Back",
      existingEntityId: "missing",
    });
    expect(result.entityId).not.toBe("missing");
    expect(world.systems.get(result.entityId)?.name).toBe("Back");
  });

  it("Group create, update and delete", async () => {
    const api = createWorld();
    const git = createWorld();

    const apiGroup = await call(
      api.router.createGroup,
      { name: "Team" },
      { context: api.rpcContext() },
    );
    const gitGroup = await git.gitops.reconcile({ kind: "Group", name: "Team" });
    expect(git.take({ $ID: gitGroup.entityId })).toEqual(
      api.take({ $ID: apiGroup.id }),
    );

    await call(
      api.router.updateGroup,
      { id: apiGroup.id, data: { name: "Team 2" } },
      { context: api.rpcContext() },
    );
    await git.gitops.reconcile({
      kind: "Group",
      name: "Team 2",
      existingEntityId: gitGroup.entityId,
    });
    const gitUpdate = git.take({ $ID: gitGroup.entityId });
    expect(gitUpdate).toEqual(api.take({ $ID: apiGroup.id }));
    expect(gitUpdate).toContain("notification.upsert:catalog.group:$ID:Team 2");

    await call(
      api.router.deleteGroup,
      { id: apiGroup.id },
      { context: api.rpcContext() },
    );
    await git.gitops.delete({ kind: "Group", entityId: gitGroup.entityId });
    const gitDelete = git.take({ $ID: gitGroup.entityId });
    expect(gitDelete).toEqual(api.take({ $ID: apiGroup.id }));
    expect(gitDelete).toEqual([
      "hook:core.resource.deleted:$ID",
      "entity.tombstone:group:$ID",
      "notification.remove:catalog.group:$ID",
      "cache.topology",
      "signal:catalog.changed:group:deleted:$ID",
      "grants.release:catalog.group:$ID",
    ]);
  });

  it("Environment create, update and delete (emits environmentDeleted)", async () => {
    const api = createWorld();
    const git = createWorld();

    await call(
      api.router.createEnvironment,
      { name: "prod" },
      { context: api.rpcContext() },
    );
    const gitEnv = await git.gitops.reconcile({ kind: "Environment", name: "prod" });
    expect(gitEnv.entityId).toBe("env-1");
    expect(git.take()).toEqual(api.take());

    await call(
      api.router.updateEnvironment,
      {
        environmentId: "env-1",
        data: { name: "production", metadata: {} },
      },
      { context: api.rpcContext() },
    );
    await git.gitops.reconcile({
      kind: "Environment",
      name: "production",
      existingEntityId: "env-1",
    });
    expect(git.take()).toEqual(api.take());

    await call(
      api.router.deleteEnvironment,
      { environmentId: "env-1" },
      { context: api.rpcContext() },
    );
    await git.gitops.delete({ kind: "Environment", entityId: "env-1" });
    const gitDelete = git.take();
    expect(gitDelete).toEqual(api.take());
    expect(gitDelete).toEqual([
      "hook:core.resource.deleted:env-1",
      "signal:catalog.changed:environment:deleted:env-1",
      "grants.release:catalog.environment:env-1",
    ]);
  });

  it("System.groups adds and removes memberships like the API", async () => {
    const setup = async () => {
      const world = createWorld();
      await world.store.createSystem({ name: "S" }, "sys-1");
      await world.store.createGroup({ name: "A" }, "g-a");
      await world.store.createGroup({ name: "B" }, "g-b");
      await world.store.addSystemToGroup({ groupId: "g-a", systemId: "sys-1" });
      world.refs.set("Group:b", "g-b");
      world.take();
      return world;
    };

    // API: add B, then remove A.
    const api = await setup();
    await call(
      api.router.addSystemToGroup,
      { groupId: "g-b", systemId: "sys-1" },
      { context: api.rpcContext() },
    );
    await call(
      api.router.removeSystemFromGroup,
      { groupId: "g-a", systemId: "sys-1" },
      { context: api.rpcContext() },
    );

    // GitOps: desired groups = [B].
    const git = await setup();
    await git.gitops.extension({
      namespace: systemGroupsExtensionStatic.namespace,
      systemId: "sys-1",
      refs: [{ apiVersion: "checkstack.dev/v1", kind: "Group", name: "b" }],
    });

    const gitLog = git.take();
    expect(gitLog).toEqual(api.take());
    expect(gitLog).toContain("notification.parents:sys-1:[g-a,g-b]");
    expect(gitLog).toContain("notification.parents:sys-1:[g-b]");
    expect(gitLog).toContain("signal:catalog.changed:membership:updated:sys-1");
    expect(git.systemGroups).toEqual([{ groupId: "g-b", systemId: "sys-1" }]);
  });

  it("N7: a link from another provider's System to this provider's Group survives this provider's syncs", async () => {
    // Provider A owns Group "shared" (g-shared) and System sys-a; provider B
    // owns System sys-b. A reference resolves to the object whatever provider
    // manages it, so B's System may join A's Group. Links are declared on the
    // System side only: each System's sync diffs ITS OWN memberships, so A's
    // syncs never remove B's link and B's syncs never touch A's System.
    const world = createWorld();
    await world.store.createSystem({ name: "A" }, "sys-a");
    await world.store.createSystem({ name: "B" }, "sys-b");
    await world.store.createGroup({ name: "Shared" }, "g-shared");
    await world.store.createGroup({ name: "Other" }, "g-other");
    world.refs.set("Group:shared", "g-shared");
    world.refs.set("Group:other", "g-other");

    // B: sys-b joins A's group.
    await world.gitops.extension({
      namespace: systemGroupsExtensionStatic.namespace,
      systemId: "sys-b",
      refs: [{ apiVersion: "checkstack.dev/v1", kind: "Group", name: "shared" }],
    });
    // A re-syncs its Group and its System (which declares other groups).
    await world.gitops.reconcile({
      kind: "Group",
      name: "shared",
      existingEntityId: "g-shared",
    });
    await world.gitops.extension({
      namespace: systemGroupsExtensionStatic.namespace,
      systemId: "sys-a",
      refs: [{ apiVersion: "checkstack.dev/v1", kind: "Group", name: "other" }],
    });
    expect(world.systemGroups).toContainEqual({ groupId: "g-shared", systemId: "sys-b" });
    expect(world.systemGroups).toContainEqual({ groupId: "g-other", systemId: "sys-a" });

    // B moving its System elsewhere changes only sys-b's memberships.
    await world.gitops.extension({
      namespace: systemGroupsExtensionStatic.namespace,
      systemId: "sys-b",
      refs: [{ apiVersion: "checkstack.dev/v1", kind: "Group", name: "other" }],
    });
    expect(world.systemGroups.toSorted((x, y) => x.systemId.localeCompare(y.systemId))).toEqual([
      { groupId: "g-other", systemId: "sys-a" },
      { groupId: "g-other", systemId: "sys-b" },
    ]);
  });

  it("System.environments sets memberships like the API", async () => {
    const setup = async () => {
      const world = createWorld();
      await world.store.createSystem({ name: "S" }, "sys-1");
      await world.store.setSystemEnvironments({
        systemId: "sys-1",
        environmentIds: ["env-old"],
      });
      world.refs.set("Environment:prod", "env-prod");
      world.take();
      return world;
    };

    const api = await setup();
    await call(
      api.router.setSystemEnvironments,
      { systemId: "sys-1", environmentIds: ["env-prod"] },
      { context: api.rpcContext() },
    );

    const git = await setup();
    await git.gitops.extension({
      namespace: systemEnvironmentsExtensionStatic.namespace,
      systemId: "sys-1",
      refs: [{ apiVersion: "checkstack.dev/v1", kind: "Environment", name: "prod" }],
    });

    const gitLog = git.take();
    expect(gitLog).toEqual(api.take());
    expect(gitLog).toEqual([
      "hook:core.resource.updated:sys-1",
      "signal:catalog.changed:membership:updated:sys-1",
    ]);
    expect(git.systemEnvironments).toEqual([
      { systemId: "sys-1", environmentId: "env-prod" },
    ]);
  });
});
