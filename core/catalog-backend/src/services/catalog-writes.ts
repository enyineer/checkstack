import {
  emitResourceLifecycle,
  type EmitHookFn,
  type OutboxExecutor,
  type ResourceRegistration,
} from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import {
  CATALOG_CHANGED,
  catalogGroupTarget,
  catalogSystemTarget,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  extractErrorMessage,
  type InferClient,
  type Logger,
  noLongerExistsText,
} from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import type { NotificationApi } from "@checkstack/notification-common";
import type { SignalService } from "@checkstack/signal-common";
import type { CatalogCache } from "../cache";
import {
  removeCatalogEntity,
  toCatalogGroupState,
  toCatalogSystemState,
  writeCatalogGroupEntity,
  writeCatalogSystemEntity,
  type CatalogGroupState,
  type CatalogSystemState,
} from "../catalog-entity";
import type { EntityService } from "./entity-service";
import { isUniqueViolation } from "./pg-errors";

/**
 * The ONE write path for catalog systems, groups and environments.
 *
 * Both the RPC router and the GitOps kinds call these methods, so every write
 * gets the same side effects no matter where it came from:
 *
 * - the reactive `catalog-system` / `catalog-group` entity write or tombstone
 *   (fires `catalog.created` / `catalog.deleted`; healthcheck, dependency,
 *   dashboards, slo and incident clean up on the tombstone),
 * - the notification resource upsert / removal and parent-edge refresh,
 * - topology / contact cache invalidation,
 * - the `catalog.changed` realtime broadcast,
 * - the generic `core.resource.created|updated|deleted` lifecycle hooks for
 *   systems, groups and environments (outbox hooks, recorded through the
 *   SAME transaction as the write so they commit or roll back with it, only
 *   for what actually changed),
 * - the system-name uniqueness check.
 *
 * Anything that depends on the RPC CALLER (team ownership, group read checks,
 * error mapping to `ORPCError`) stays in the router. The methods throw the
 * domain errors below; callers map them.
 */

/** A write would give a system a name another system already uses. */
export class CatalogNameConflictError extends Error {
  readonly entity = "System";
  constructor(readonly conflictingName: string) {
    super(`A system named "${conflictingName}" already exists`);
    this.name = "CatalogNameConflictError";
  }
}

/** The system / group / environment to write does not exist. */
export class CatalogNotFoundError extends Error {
  constructor(
    readonly entity: "System" | "Group" | "Environment",
    readonly id: string,
  ) {
    super(noLongerExistsText({ thing: entity.toLowerCase() }));
    this.name = "CatalogNotFoundError";
  }
}

/** The EntityService methods the write path needs (a fake in tests). */
export type CatalogWriteStore = Pick<
  EntityService,
  | "inTransaction"
  | "getSystem"
  | "getSystemByName"
  | "createSystem"
  | "updateSystem"
  | "deleteSystem"
  | "getGroups"
  | "createGroup"
  | "updateGroup"
  | "deleteGroup"
  | "addSystemToGroup"
  | "removeSystemFromGroup"
  | "getEnvironment"
  | "getEnvironmentsForSystem"
  | "createEnvironment"
  | "updateEnvironment"
  | "deleteEnvironment"
  | "setSystemEnvironments"
  | "changeSystemEnvironments"
  | "reorderGroups"
  | "setDefaultEnvironment"
>;

export type CatalogNotificationClient = Pick<
  InferClient<typeof NotificationApi>,
  | "upsertNotificationResource"
  | "removeNotificationResource"
  | "setNotificationResourceParents"
>;

/** The auth call a system delete makes first (a fake in tests). */
export type CatalogGrantClient = Pick<
  InferClient<typeof AuthApi>,
  "keepChildrenPrivate"
>;

export interface CatalogWriteDeps {
  store: CatalogWriteStore;
  /**
   * The system resource's handle: what follows a group or an environment (a
   * status page) is told before a system leaves it. Optional so tests can omit
   * it; the plugin always passes it.
   */
  systemRegistration?: Pick<ResourceRegistration, "beforeLeave" | "regrouped">;
  authClient: CatalogGrantClient;
  notificationClient: CatalogNotificationClient;
  cache: Pick<CatalogCache, "invalidateTopology" | "invalidateContacts">;
  logger: Logger;
  /** Optional so tests can omit it; without it nothing is broadcast. */
  signalService?: Pick<SignalService, "broadcast">;
  /** Resolvers for the reactive catalog entities (§10.4). Undefined in tests. */
  getSystemEntity?: () => EntityHandle<CatalogSystemState> | undefined;
  getGroupEntity?: () => EntityHandle<CatalogGroupState> | undefined;
  /**
   * The plugin's hook emitter. Available from `afterPluginsReady`; a caller
   * that has its own (an RPC context) may pass it per call (`emitHook`)
   * instead.
   */
  getEmitHook?: () => EmitHookFn | undefined;
}

type SystemInput = Parameters<EntityService["createSystem"]>[0];
/** Partial system update: `description: null` clears, `undefined` leaves. */
type SystemUpdate = Parameters<EntityService["updateSystem"]>[1];
type GroupInput = Parameters<EntityService["createGroup"]>[0];
/** Partial environment update: `description: null` clears, `undefined` leaves. */
type EnvironmentUpdate = Parameters<EntityService["updateEnvironment"]>[1];
type EnvironmentInput = Parameters<EntityService["createEnvironment"]>[0];

export type CatalogChangedPayload = {
  entity: "system" | "group" | "environment" | "membership";
  action: "created" | "updated" | "deleted";
  id?: string;
};

/** The top-level fields a partial update actually sets (`undefined` = untouched). */
const changedKeys = (data: object): string[] =>
  Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);

export function createCatalogWriteService({
  store,
  systemRegistration,
  authClient,
  notificationClient,
  cache,
  logger,
  signalService,
  getSystemEntity,
  getGroupEntity,
  getEmitHook,
}: CatalogWriteDeps) {
  /**
   * Fire the `catalog.changed` signal so every client's `[[catalog]]` cache
   * refreshes after this write. Best-effort: a signal failure must never fail
   * the mutation (the data is already committed), so swallow + log.
   */
  /**
   * Run `emit` with the caller's hook emitter, falling back to the plugin's.
   * Without either, warn: the write itself is already committed.
   */
  const withEmitter = async ({
    emitHook,
    what,
    emit,
  }: {
    emitHook?: EmitHookFn;
    what: string;
    emit: (emitHook: EmitHookFn) => Promise<void>;
  }) => {
    const resolved = emitHook ?? getEmitHook?.();
    if (resolved) {
      await emit(resolved);
    } else {
      logger.warn(`No hook emitter available: ${what} not emitted`);
    }
  };

  const broadcastChanged = async (payload: CatalogChangedPayload) => {
    try {
      await signalService?.broadcast({ signal: CATALOG_CHANGED, payload });
    } catch (error) {
      logger.warn(
        `Failed to broadcast catalog.changed signal: ${extractErrorMessage(error, "unknown")}`,
      );
    }
  };

  // Resource lifecycle: catalog pushes systems and groups into
  // notification-backend's resource registry. The platform takes over from
  // there (specs, per-resource groups, parent edges at dispatch time). All
  // best-effort: the catalog write is already committed.
  const upsertResource = async ({
    targetTypeId,
    id,
    name,
    label,
  }: {
    targetTypeId: string;
    id: string;
    name: string;
    label: string;
  }) => {
    try {
      await notificationClient.upsertNotificationResource({
        targetTypeId,
        resource: { resourceKey: id, displayLabel: name },
      });
    } catch (error) {
      logger.warn(
        `Failed to upsert notification resource for ${label} ${id}: ${extractErrorMessage(error)}`,
      );
    }
  };

  const removeResource = async ({
    targetTypeId,
    id,
    label,
  }: {
    targetTypeId: string;
    id: string;
    label: string;
  }) => {
    try {
      await notificationClient.removeNotificationResource({
        targetTypeId,
        resourceKey: id,
      });
    } catch (error) {
      logger.warn(
        `Failed to remove notification resource for ${label} ${id}: ${extractErrorMessage(error)}`,
      );
    }
  };

  const refreshSystemParents = async (systemId: string) => {
    try {
      const groups = await store.getGroups();
      const parents = groups
        .filter((g) => g.systemIds?.includes(systemId))
        .map((g) => ({
          parentTargetTypeId: catalogGroupTarget.id,
          parentResourceKey: g.id,
        }));
      await notificationClient.setNotificationResourceParents({
        childTargetTypeId: catalogSystemTarget.id,
        childResourceKey: systemId,
        parents,
      });
    } catch (error) {
      logger.warn(
        `Failed to refresh notification parents for system ${systemId}: ${extractErrorMessage(error)}`,
      );
    }
  };

  /** Reject a name another system (not `selfId`) already uses. */
  const assertSystemNameFree = async ({
    name,
    selfId,
  }: {
    name: string;
    selfId?: string;
  }) => {
    const clash = await store.getSystemByName(name);
    if (clash && clash.id !== selfId) {
      throw new CatalogNameConflictError(name);
    }
  };

  /** A membership change updates the SYSTEM (its groups / environments). */
  const emitSystemUpdated = async ({
    emitHook,
    tx,
    systemId,
    changedFields,
  }: {
    emitHook?: EmitHookFn;
    tx: OutboxExecutor;
    systemId: string;
    changedFields: string[];
  }) =>
    withEmitter({
      emitHook,
      what: `core.resource.updated for system ${systemId}`,
      emit: (hook) =>
        emitResourceLifecycle({
          emitHook: hook,
          tx,
          event: "updated",
          resourceType: catalogResourceTypes.system,
          ids: [systemId],
          changedFields,
        }),
    });

  // ── Systems ──────────────────────────────────────────────────────────

  const createSystem = async ({
    data,
    emitHook,
  }: {
    data: SystemInput;
    emitHook?: EmitHookFn;
  }) => {
    // Clean error on the common path; the DB unique index (lower(name)) plus
    // the catch below cover the concurrent-create race.
    await assertSystemNameFree({ name: data.name });

    // Drive the create through the reactive `catalog-system` entity (§10.4):
    // `apply` performs the REAL write and returns the new state; the deriver
    // fires `catalog.created`. The id is generated up front so the handle is
    // keyed on it and `prev` reads the not-yet-existing row as absent.
    const systemId = crypto.randomUUID();
    let result!: Awaited<ReturnType<CatalogWriteStore["createSystem"]>>;
    try {
      await writeCatalogSystemEntity({
        handle: getSystemEntity?.(),
        systemId,
        // The insert and the outbox event share ONE transaction.
        apply: () =>
          store.inTransaction({
            run: async ({ tx, store: txStore }) => {
              result = await txStore.createSystem(data, systemId);
              await withEmitter({
                emitHook,
                what: `core.resource.created for system ${result.id}`,
                emit: (hook) =>
                  emitResourceLifecycle({
                    emitHook: hook,
                    tx,
                    event: "created",
                    resourceType: catalogResourceTypes.system,
                    ids: [result.id],
                  }),
              });
              return toCatalogSystemState({
                name: result.name,
                description: result.description,
                metadata: result.metadata,
              });
            },
          }),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new CatalogNameConflictError(data.name);
      }
      throw error;
    }

    await upsertResource({
      targetTypeId: catalogSystemTarget.id,
      id: result.id,
      name: result.name,
      label: "system",
    });
    await refreshSystemParents(result.id);
    await cache.invalidateTopology();
    await broadcastChanged({ entity: "system", action: "created", id: result.id });
    return result;
  };

  const updateSystem = async ({
    id,
    data,
    emitHook,
  }: {
    id: string;
    data: SystemUpdate;
    emitHook?: EmitHookFn;
  }) => {
    // Probe first so a missing system is NOT_FOUND without an entity write.
    const exists = await store.getSystem(id);
    if (!exists) {
      throw new CatalogNotFoundError("System", id);
    }
    // A rename cannot sidestep the create-side uniqueness guard.
    if (data.name !== undefined) {
      await assertSystemNameFree({ name: data.name, selfId: id });
    }

    // The REAL update runs INSIDE `apply`, so `prev` is snapshotted before
    // the write and the deriver fires `catalog.updated`. The handle diffs, so
    // a save with no change stays a no-op for automations.
    let result!: NonNullable<Awaited<ReturnType<CatalogWriteStore["updateSystem"]>>>;
    try {
      await writeCatalogSystemEntity({
        handle: getSystemEntity?.(),
        systemId: id,
        apply: async () => {
          const state = await store.inTransaction({
            run: async ({ tx, store: txStore }) => {
              const updated = await txStore.updateSystem(id, data);
              if (!updated) {
                throw new CatalogNotFoundError("System", id);
              }
              result = updated;
              // A no-op update (no field set) changed nothing: announce nothing.
              if (changedKeys(data).length > 0) {
                await withEmitter({
                  emitHook,
                  what: `core.resource.updated for system ${result.id}`,
                  emit: (hook) =>
                    emitResourceLifecycle({
                      emitHook: hook,
                      tx,
                      event: "updated",
                      resourceType: catalogResourceTypes.system,
                      ids: [result.id],
                      changedFields: changedKeys(data),
                    }),
                });
              }
              return toCatalogSystemState({
                name: result.name,
                description: result.description,
                metadata: result.metadata,
              });
            },
          });
          // Right after the commit: the recorded event can be delivered from
          // now on, and who reacts to it reads the system through this cache.
          await cache.invalidateTopology();
          return state;
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new CatalogNameConflictError(data.name ?? exists.name);
      }
      throw error;
    }

    // Refresh the display label in notification-backend on rename.
    if (data.name !== undefined) {
      await upsertResource({
        targetTypeId: catalogSystemTarget.id,
        id: result.id,
        name: result.name,
        label: "system",
      });
    }
    await broadcastChanged({ entity: "system", action: "updated", id: result.id });
    return result;
  };

  /** Returns whether there was a system to delete. */
  const deleteSystem = async ({
    id,
    emitHook,
  }: {
    id: string;
    emitHook?: EmitHookFn;
  }) => {
    let deleted = true;
    // What is attached to a private system can be private only through it, so
    // that privacy is written onto it first. A failure stops the delete: the
    // system can be deleted again, disclosed incidents cannot be taken back.
    await authClient.keepChildrenPrivate({
      objectType: catalogResourceTypes.system,
      objectId: id,
    });
    // The REAL delete runs INSIDE `apply`; the tombstone fires
    // `catalog.deleted` and the cross-plugin cleanup reactors
    // (incident/dependency/slo/healthcheck/dashboards) via onEntityChanged.
    await removeCatalogEntity({
      handle: getSystemEntity?.(),
      id,
      apply: async () => {
        await store.inTransaction({
          run: async ({ tx, store: txStore }) => {
            deleted = (await txStore.deleteSystem(id)) !== false;
            if (!deleted) return;
            await withEmitter({
              emitHook,
              what: `core.resource.deleted for system ${id}`,
              emit: (hook) =>
                emitResourceLifecycle({
                  emitHook: hook,
                  tx,
                  event: "deleted",
                  resourceType: catalogResourceTypes.system,
                  ids: [id],
                }),
            });
          },
        });
        // Right after the commit, as for an update.
        await Promise.all([
          cache.invalidateTopology(),
          cache.invalidateContacts(id),
        ]);
      },
    });
    await removeResource({
      targetTypeId: catalogSystemTarget.id,
      id,
      label: "system",
    });
    await systemRegistration?.regrouped();
    await broadcastChanged({ entity: "system", action: "deleted", id });
    return deleted;
  };

  // ── Groups ───────────────────────────────────────────────────────────

  const createGroup = async ({
    data,
    emitHook,
  }: {
    data: GroupInput;
    emitHook?: EmitHookFn;
  }) => {
    const groupId = crypto.randomUUID();
    let result!: Awaited<ReturnType<CatalogWriteStore["createGroup"]>>;
    await writeCatalogGroupEntity({
      handle: getGroupEntity?.(),
      groupId,
      apply: () =>
        store.inTransaction({
          run: async ({ tx, store: txStore }) => {
            result = await txStore.createGroup(data, groupId);
            await withEmitter({
              emitHook,
              what: `core.resource.created for group ${result.id}`,
              emit: (hook) =>
                emitResourceLifecycle({
                  emitHook: hook,
                  tx,
                  event: "created",
                  resourceType: catalogResourceTypes.group,
                  ids: [result.id],
                }),
            });
            return toCatalogGroupState({
              name: result.name,
              metadata: result.metadata,
            });
          },
        }),
    });
    await upsertResource({
      targetTypeId: catalogGroupTarget.id,
      id: result.id,
      name: result.name,
      label: "catalog group",
    });
    await cache.invalidateTopology();
    await broadcastChanged({ entity: "group", action: "created", id: result.id });
    // New groups have no systems yet.
    return { ...result, systemIds: [] };
  };

  const updateGroup = async ({
    id,
    data,
    emitHook,
  }: {
    id: string;
    data: Partial<GroupInput>;
    emitHook?: EmitHookFn;
  }) => {
    const existing = await store.getGroups();
    if (!existing.some((g) => g.id === id)) {
      throw new CatalogNotFoundError("Group", id);
    }

    // No `catalog.group.updated` hook exists, so the deriver fires nothing on
    // a pure update, but the entity state stays current for scope/conditions.
    let fullGroup!: Awaited<ReturnType<CatalogWriteStore["getGroups"]>>[number];
    await writeCatalogGroupEntity({
      handle: getGroupEntity?.(),
      groupId: id,
      apply: () =>
        store.inTransaction({
          run: async ({ tx, store: txStore }) => {
            const result = await txStore.updateGroup(id, data);
            if (!result) {
              throw new CatalogNotFoundError("Group", id);
            }
            const groups = await txStore.getGroups();
            const updated = groups.find((g) => g.id === result.id);
            if (!updated) {
              throw new Error("Group not found after update");
            }
            fullGroup = updated;
            // A no-op update (no field set) changed nothing: announce nothing.
            if (changedKeys(data).length > 0) {
              await withEmitter({
                emitHook,
                what: `core.resource.updated for group ${fullGroup.id}`,
                emit: (hook) =>
                  emitResourceLifecycle({
                    emitHook: hook,
                    tx,
                    event: "updated",
                    resourceType: catalogResourceTypes.group,
                    ids: [fullGroup.id],
                    changedFields: changedKeys(data),
                  }),
              });
            }
            return toCatalogGroupState({
              name: fullGroup.name,
              metadata: fullGroup.metadata,
            });
          },
        }),
    });

    await cache.invalidateTopology();
    if (data.name !== undefined) {
      await upsertResource({
        targetTypeId: catalogGroupTarget.id,
        id: fullGroup.id,
        name: fullGroup.name,
        label: "catalog group",
      });
    }
    await broadcastChanged({ entity: "group", action: "updated", id: fullGroup.id });
    return fullGroup;
  };

  /** Returns whether there was a group to delete. */
  const deleteGroup = async ({
    id,
    emitHook,
  }: {
    id: string;
    emitHook?: EmitHookFn;
  }) => {
    let deleted = true;
    const groups = await store.getGroups();
    const group = groups.find((g) => g.id === id);
    await systemRegistration?.beforeLeave({
      container: { type: catalogResourceTypes.group, id },
      ids: group?.systemIds ?? [],
    });
    await removeCatalogEntity({
      handle: getGroupEntity?.(),
      id,
      apply: () =>
        store.inTransaction({
          run: async ({ tx, store: txStore }) => {
            deleted = (await txStore.deleteGroup(id)) !== false;
            if (!deleted) return;
            await withEmitter({
              emitHook,
              what: `core.resource.deleted for group ${id}`,
              emit: (hook) =>
                emitResourceLifecycle({
                  emitHook: hook,
                  tx,
                  event: "deleted",
                  resourceType: catalogResourceTypes.group,
                  ids: [id],
                }),
            });
          },
        }),
    });
    await removeResource({
      targetTypeId: catalogGroupTarget.id,
      id,
      label: "catalog group",
    });
    await cache.invalidateTopology();
    await systemRegistration?.regrouped();
    await broadcastChanged({ entity: "group", action: "deleted", id });
    return deleted;
  };

  const reorderGroups = async ({
    orderedIds,
    emitHook,
  }: {
    orderedIds: string[];
    emitHook?: EmitHookFn;
  }) => {
    await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        await txStore.reorderGroups(orderedIds);
        await withEmitter({
          emitHook,
          what: "core.resource.updated for reordered groups",
          emit: (hook) =>
            emitResourceLifecycle({
              emitHook: hook,
              tx,
              event: "updated",
              resourceType: catalogResourceTypes.group,
              ids: orderedIds,
              changedFields: ["sortOrder"],
            }),
        });
      },
    });
    await cache.invalidateTopology();
    await broadcastChanged({
      entity: "group",
      action: "updated",
      id: orderedIds[0] ?? "",
    });
  };

  const addSystemToGroup = async (props: {
    groupId: string;
    systemId: string;
    emitHook?: EmitHookFn;
  }) => {
    const { emitHook, ...membership } = props;
    await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        const inserted = await txStore.addSystemToGroup(membership);
        if (inserted !== false) {
          await emitSystemUpdated({
            emitHook,
            tx,
            systemId: props.systemId,
            changedFields: ["groups"],
          });
        }
        return inserted;
      },
    });
    await cache.invalidateTopology();
    await systemRegistration?.regrouped();
    // Push refreshed parent edges so a follow on the group covers the system.
    await refreshSystemParents(props.systemId);
    await broadcastChanged({
      entity: "membership",
      action: "updated",
      id: props.systemId,
    });
  };

  const removeSystemFromGroup = async (props: {
    groupId: string;
    systemId: string;
    emitHook?: EmitHookFn;
  }) => {
    const { emitHook, ...membership } = props;
    await systemRegistration?.beforeLeave({
      container: { type: catalogResourceTypes.group, id: props.groupId },
      ids: [props.systemId],
    });
    await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        const removed = await txStore.removeSystemFromGroup(membership);
        if (removed !== false) {
          await emitSystemUpdated({
            emitHook,
            tx,
            systemId: props.systemId,
            changedFields: ["groups"],
          });
        }
      },
    });
    await cache.invalidateTopology();
    await systemRegistration?.regrouped();
    await refreshSystemParents(props.systemId);
    await broadcastChanged({
      entity: "membership",
      action: "updated",
      id: props.systemId,
    });
  };

  // ── Environments ─────────────────────────────────────────────────────

  const createEnvironment = async ({
    data,
    emitHook,
  }: {
    data: EnvironmentInput;
    emitHook?: EmitHookFn;
  }) => {
    const created = await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        const row = await txStore.createEnvironment(data);
        await withEmitter({
          emitHook,
          what: `core.resource.created for environment ${row.id}`,
          emit: (hook) =>
            emitResourceLifecycle({
              emitHook: hook,
              tx,
              event: "created",
              resourceType: catalogResourceTypes.environment,
              ids: [row.id],
            }),
        });
        return row;
      },
    });
    await broadcastChanged({
      entity: "environment",
      action: "created",
      id: created.id,
    });
    // New environments have no systems yet.
    return { ...created, systemIds: [] };
  };

  const updateEnvironment = async ({
    id,
    data,
    emitHook,
  }: {
    id: string;
    data: EnvironmentUpdate;
    emitHook?: EmitHookFn;
  }) => {
    const existing = await store.getEnvironment(id);
    if (!existing) {
      throw new CatalogNotFoundError("Environment", id);
    }
    const updated = await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        await txStore.updateEnvironment(id, data);
        const row = await txStore.getEnvironment(id);
        if (!row) {
          throw new Error("Environment not found after update");
        }
        // A no-op update (no field set) changed nothing: announce nothing.
        if (changedKeys(data).length > 0) {
          await withEmitter({
            emitHook,
            what: `core.resource.updated for environment ${id}`,
            emit: (hook) =>
              emitResourceLifecycle({
                emitHook: hook,
                tx,
                event: "updated",
                resourceType: catalogResourceTypes.environment,
                ids: [id],
                changedFields: changedKeys(data),
              }),
          });
        }
        return row;
      },
    });
    await broadcastChanged({ entity: "environment", action: "updated", id });
    return updated;
  };

  /** Returns whether there was an environment to delete. */
  const deleteEnvironment = async ({
    id,
    emitHook,
  }: {
    id: string;
    /** The caller's hook emitter (RPC context); defaults to the plugin's. */
    emitHook?: EmitHookFn;
  }) => {
    let deleted = true;
    const environment = await store.getEnvironment(id);
    await systemRegistration?.beforeLeave({
      container: { type: catalogResourceTypes.environment, id },
      ids: environment?.systemIds ?? [],
    });
    // Streams and other consumers drop their reference to the environment
    // when the recorded event is delivered.
    await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        deleted = (await txStore.deleteEnvironment(id)) !== false;
        if (!deleted) return;
        await withEmitter({
          emitHook,
          what: `core.resource.deleted for environment ${id}`,
          emit: (hook) =>
            emitResourceLifecycle({
              emitHook: hook,
              tx,
              event: "deleted",
              resourceType: catalogResourceTypes.environment,
              ids: [id],
            }),
        });
      },
    });
    await systemRegistration?.regrouped();
    await broadcastChanged({ entity: "environment", action: "deleted", id });
    return deleted;
  };

  /** Set (or clear) the organization's default environment. */
  const setDefaultEnvironment = async ({
    environmentId,
    emitHook,
  }: {
    environmentId: string | null;
    emitHook?: EmitHookFn;
  }) => {
    const result = await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        const written = await txStore.setDefaultEnvironment({ environmentId });
        if (!written.found) return written;
        await withEmitter({
          emitHook,
          what: "core.resource.updated for the default environment",
          emit: (hook) =>
            emitResourceLifecycle({
              emitHook: hook,
              tx,
              event: "updated",
              resourceType: catalogResourceTypes.environment,
              ids: written.changedIds,
              changedFields: ["isDefault"],
            }),
        });
        return written;
      },
    });
    if (!result.found) return result;
    await broadcastChanged({
      entity: "environment",
      action: "updated",
      ...(result.defaultEnvironmentId ? { id: result.defaultEnvironmentId } : {}),
    });
    return result;
  };

  /** What follows a change of a system's environments, however it was asked for. */
  const writeEnvironments = async ({
    systemId,
    leaving,
    write,
    emitHook,
  }: {
    systemId: string;
    leaving: readonly string[];
    write: (store: CatalogWriteStore) => Promise<boolean>;
    emitHook?: EmitHookFn;
  }) => {
    for (const environmentId of leaving) {
      await systemRegistration?.beforeLeave({
        container: { type: catalogResourceTypes.environment, id: environmentId },
        ids: [systemId],
      });
    }
    // Apply the adds/removes atomically in ONE transaction and record the
    // system's `updated` event in the same transaction.
    await store.inTransaction({
      run: async ({ tx, store: txStore }) => {
        const changed = await write(txStore);
        if (changed === false) return;
        await emitSystemUpdated({
          emitHook,
          tx,
          systemId,
          changedFields: ["environments"],
        });
      },
    });
    await systemRegistration?.regrouped();
    await broadcastChanged({
      entity: "membership",
      action: "updated",
      id: systemId,
    });
  };

  const setSystemEnvironments = async ({
    emitHook,
    ...assignment
  }: {
    systemId: string;
    environmentIds: ReadonlyArray<string>;
    emitHook?: EmitHookFn;
  }) => {
    const kept = new Set(assignment.environmentIds);
    const current = await store.getEnvironmentsForSystem(assignment.systemId);
    await writeEnvironments({
      systemId: assignment.systemId,
      leaving: current
        .map(({ environmentId }) => environmentId)
        .filter((id) => !kept.has(id)),
      write: (txStore) => txStore.setSystemEnvironments(assignment),
      emitHook,
    });
  };

  const changeSystemEnvironments = async ({
    emitHook,
    ...change
  }: {
    systemId: string;
    add: ReadonlyArray<string>;
    remove: ReadonlyArray<string>;
    emitHook?: EmitHookFn;
  }) => {
    await writeEnvironments({
      systemId: change.systemId,
      leaving: change.remove,
      write: (txStore) => txStore.changeSystemEnvironments(change),
      emitHook,
    });
  };

  return {
    broadcastChanged,
    createSystem,
    updateSystem,
    deleteSystem,
    createGroup,
    updateGroup,
    deleteGroup,
    reorderGroups,
    addSystemToGroup,
    removeSystemFromGroup,
    createEnvironment,
    updateEnvironment,
    deleteEnvironment,
    setDefaultEnvironment,
    setSystemEnvironments,
    changeSystemEnvironments,
  };
}

export type CatalogWriteService = ReturnType<typeof createCatalogWriteService>;
