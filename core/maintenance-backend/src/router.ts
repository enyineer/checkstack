import { implement, ORPCError } from "@orpc/server";
import {
  maintenanceAccess,
  maintenanceContract,
  MAINTENANCE_UPDATED,
  pluginMetadata as maintenancePluginMetadata,
  ListMaintenancesInputSchema,
} from "@checkstack/maintenance-common";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  readableIdPage,
  Logger,
  resolveActor,
  type RpcContext,
} from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend";
import type { SignalService } from "@checkstack/signal-common";
import type { MaintenanceService } from "./service";
import {
  CatalogApi,
  callerHasGlobalRule,
  filterIdsBySystemVisibility,
  findUnattachableSystems,
} from "@checkstack/catalog-common";
import { qualifyAccessRuleId } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import type { InferClient } from "@checkstack/common";
import { notifyAffectedSystems } from "./notifications";
import type {
  MaintenanceUpdate,
  MaintenanceWithSystems,
  BulkMaintenanceActionResult,
} from "@checkstack/maintenance-common";
import type { MaintenanceCache } from "./cache";
import {
  removeMaintenanceEntity,
  toMaintenanceEntityState,
  writeMaintenanceEntity,
  type MaintenanceEntityState,
} from "./entity";
import {
  resolveMaintenanceAudience,
  filterByAudience,
  scopeEditHistory,
  resolveMaintenanceManage,
  canEditMaintenanceUpdate,
} from "./read-visibility";

export interface MaintenanceRouterDeps {
  service: MaintenanceService;
  signalService: SignalService;
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<
    typeof import("@checkstack/notification-common").NotificationApi
  >;
  authClient: InferClient<typeof AuthApi>;
  logger: Logger;
  cache: MaintenanceCache;
  /**
   * Reactive `maintenance` entity handle (reactive automation engine §10.2).
   * PLUGIN-BACKED (Model B): the `maintenances` + `maintenance_systems` tables
   * ARE the current-state storage. Mutation sites drive the REAL write through
   * `handle.mutate` / `handle.remove` (the write runs inside `apply`); the
   * change-deriver re-emits the `maintenance.created` / `maintenance.updated`
   * trigger events that automations match.
   */
  entityHandle: EntityHandle<MaintenanceEntityState>;
}

export function createRouter({
  service,
  signalService,
  catalogClient,
  notificationClient,
  authClient,
  logger,
  cache,
  entityHandle,
}: MaintenanceRouterDeps) {
  /**
   * Resolve user IDs to profile names for a list of updates.
   * Falls back to undefined if the user cannot be found.
   */
  async function resolveUserNames(
    updates: MaintenanceUpdate[],
  ): Promise<MaintenanceUpdate[]> {
    const userIds = [
      ...new Set(updates.map((u) => u.createdBy).filter(Boolean)),
    ];
    if (userIds.length === 0) return updates;

    const userMap = new Map<string, string>();
    await Promise.all(
      userIds.map(async (userId) => {
        try {
          const user = await authClient.getUserById({ userId: userId! });
          if (user?.name) {
            userMap.set(userId!, user.name);
          }
        } catch {
          // User not found, skip
        }
      }),
    );

    return updates.map((update) => ({
      ...update,
      createdByName: update.createdBy
        ? (userMap.get(update.createdBy) ?? undefined)
        : undefined,
    }));
  }

  /**
   * Fetch system names for a list of system IDs.
   */
  async function resolveSystemNames(
    systemIds: string[],
  ): Promise<Map<string, string>> {
    const systemNames = new Map<string, string>();
    if (systemIds.length === 0) return systemNames;

    await Promise.all(
      [...new Set(systemIds)].map(async (systemId) => {
        try {
          const system = await catalogClient.getSystem({ systemId });
          if (system?.name) {
            systemNames.set(systemId, system.name);
          }
        } catch {
          // System not found, skip
        }
      }),
    );
    return systemNames;
  }

  /**
   * Close a single maintenance early (status → completed) and run the full
   * post-mutation sequence (entity write → cache invalidate → signal → notify).
   * Returns `"notFound"` for a missing maintenance WITHOUT throwing, so the
   * single-item handler (404) and the bulk handler (per-id outcome) share one
   * path. This is the "resolve"-equivalent action for a maintenance.
   */
  async function closeOneMaintenance({
    id,
    message,
    userId,
    actor,
  }: {
    id: string;
    message?: string;
    userId?: string;
    actor: ReturnType<typeof resolveActor>;
  }): Promise<{
    status: "completed" | "notFound";
    maintenance?: MaintenanceWithSystems;
  }> {
    const existing = await service.getMaintenance(id);
    if (!existing) return { status: "notFound" };

    let closed: MaintenanceWithSystems | undefined;
    await writeMaintenanceEntity({
      handle: entityHandle,
      maintenanceId: id,
      opts: { actor },
      apply: async () => {
        closed = await service.closeMaintenance(id, message, userId);
        // A race could delete the maintenance between probe and write; fall
        // back to the pre-write snapshot so the entity diff is a no-op.
        return toMaintenanceEntityState(closed ?? existing);
      },
    });
    if (!closed) return { status: "notFound" };

    await cache.invalidateForMutation({
      maintenanceId: closed.id,
      systemIds: closed.systemIds,
    });
    await signalService.broadcast(MAINTENANCE_UPDATED, {
      maintenanceId: closed.id,
      systemIds: closed.systemIds,
      action: "closed",
    });
    const systemNames = await resolveSystemNames(closed.systemIds);
    await notifyAffectedSystems({
      catalogClient,
      notificationClient,
      logger,
      maintenanceId: closed.id,
      maintenanceTitle: closed.title,
      description: closed.description,
      startAt: closed.startAt,
      endAt: closed.endAt,
      systemIds: closed.systemIds,
      systemNames,
      action: "completed",
      updateMessage: message,
    });
    return { status: "completed", maintenance: closed };
  }

  /**
   * Delete a single maintenance + post-mutation sequence (entity tombstone →
   * cache invalidate → signal). Returns `"notFound"` when the row does not
   * exist, matching the single-item handler's historical `{ success: false }`.
   */
  async function deleteOneMaintenance({
    id,
    actor,
  }: {
    id: string;
    actor: ReturnType<typeof resolveActor>;
  }): Promise<"deleted" | "notFound"> {
    const maintenance = await service.getMaintenance(id);
    if (!maintenance) return "notFound";

    let success = false;
    await removeMaintenanceEntity({
      handle: entityHandle,
      maintenanceId: id,
      opts: { actor },
      apply: async () => {
        success = await service.deleteMaintenance(id);
      },
    });
    if (!success) return "notFound";

    await cache.invalidateForMutation({
      maintenanceId: id,
      systemIds: maintenance.systemIds,
    });
    await signalService.broadcast(MAINTENANCE_UPDATED, {
      maintenanceId: id,
      systemIds: maintenance.systemIds,
      action: "closed", // "closed" doubles for delete (historical behaviour).
    });
    return "deleted";
  }

  const os = implement(maintenanceContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  /**
   * Private systems propagate: a maintenance attached ONLY to systems the
   * caller cannot read (team-private) is hidden, whatever its own grants say.
   * A multi-system maintenance is visible when ANY linked system is readable.
   */
  const visibleBySystem = async ({
    context,
    ids,
  }: {
    context: Pick<RpcContext, "user" | "auth">;
    ids: string[];
  }): Promise<Set<string>> =>
    filterIdsBySystemVisibility({
      user: context.user,
      auth: context.auth,
      ids,
      loadSystemIds: (maintenanceIds) =>
        service.listSystemIdsByMaintenance(maintenanceIds),
    });

  return os.router({
    listMaintenances: os.listMaintenances.handler(async ({ input: rawInput, context }) => {
      // The contract defaults only apply when an input object is sent.
      const { limit, offset, ...filters } = ListMaintenancesInputSchema.parse(
        rawInput ?? {},
      );
      // Free-text searches are unbounded in shape, so they bypass the shared
      // id-list cache instead of fragmenting it into one entry per term.
      const listOrderedIds = () =>
        filters.query
          ? service.listMaintenanceIds(filters)
          : cache.wrapList(filters, () => service.listMaintenanceIds(filters));
      // The platform exposes `listAccess` for the `listKey` rule on every call:
      // resolve the READABLE ordered ids first so `total` and the page are
      // exact for team-scoped callers too (a SQL LIMIT before the read
      // post-filter would return short pages and a wrong total). The
      // post-filter still enforces on the final output.
      const readable = context.listAccess?.items;
      const { items, total } = await readableIdPage({
        limit,
        offset,
        listOrderedIds,
        // Absent only if the contract drops `listKey`; then every row is
        // readable and the platform post-filter is the sole gate.
        filterReadableIds: async ({ ids }) => {
          const readableIds = readable
            ? await readable.filterReadableIds({ ids })
            : ids;
          const visible = await visibleBySystem({ context, ids: readableIds });
          return readableIds.filter((id) => visible.has(id));
        },
        // The ids were already narrowed by the list filters (status, completed,
        // system, query). The by-ids read must NOT re-apply the service default
        // that hides completed windows, or a page of completed rows loads empty.
        loadRows: ({ ids }) =>
          service.listMaintenances({ ids, includeCompleted: true }),
      });
      return { items, total, limit, offset };
    }),

    resolveMaintenanceRefs: os.resolveMaintenanceRefs.handler(
      async ({ input, context }) => {
        // Existence here; READ permission via the contract's
        // `listKey: "maintenances"` post-filter on the way out. An id failing
        // either test is simply absent, so deleted and unreadable are
        // indistinguishable to the caller.
        const existing = await service.findExistingMaintenanceIds(input.ids);
        const visible = await visibleBySystem({ context, ids: existing });
        const ids = existing.filter((id) => visible.has(id));
        return { maintenances: ids.map((id) => ({ id })) };
      },
    ),

    getMaintenance: os.getMaintenance.handler(async ({ input, context }) => {
      const result = await cache.wrapMaintenance(input.id, () =>
        service.getMaintenance(input.id),
      );
      if (!result) {
        return null;
      }
      // Private systems propagate (same answer as an unknown id: no oracle).
      const visibleIds = await visibleBySystem({ context, ids: [input.id] });
      if (!visibleIds.has(input.id)) {
        return null;
      }
      // Item 3/5: filter updates + hotlinks by the caller's audience
      // SERVER-SIDE (never CSS). The cache stores the full record; visibility is
      // applied per-request so an internal note or logged-in-only link never
      // ships to an anonymous or non-manager caller.
      const audience = await resolveMaintenanceAudience({
        context: { user: context.user, auth: context.auth },
        maintenanceId: input.id,
      });
      // User-name resolution stays outside the cache: it's a foreign-system
      // lookup with its own freshness needs.
      // Filter by current visibility, THEN strip the manager-only edit history
      // (a prior version may have been internal before being made public).
      const updatesWithNames = await resolveUserNames(
        scopeEditHistory(filterByAudience(result.updates, audience), audience),
      );
      return {
        ...result,
        updates: updatesWithNames,
        links: filterByAudience(result.links, audience),
      };
    }),

    getMaintenancesForSystem: os.getMaintenancesForSystem.handler(
      async ({ input }) => {
        return cache.wrapSystem(input.systemId, () =>
          service.getMaintenancesForSystem(input.systemId),
        );
      },
    ),

    getBulkMaintenancesForSystems: os.getBulkMaintenancesForSystems.handler(
      async ({ input }) => {
        // Per-entity caching: see ./cache.ts for the invalidation contract.
        const maintenances: Record<
          string,
          Awaited<ReturnType<typeof service.getMaintenancesForSystem>>
        > = {};
        await Promise.all(
          input.systemIds.map(async (systemId) => {
            maintenances[systemId] = await cache.wrapSystem(systemId, () =>
              service.getMaintenancesForSystem(systemId),
            );
          }),
        );
        return { maintenances };
      },
    ),

    getBulkMaintenanceUpdates: os.getBulkMaintenanceUpdates.handler(
      async ({ input, context }) => {
        const visible = await visibleBySystem({
          context,
          ids: input.maintenanceIds,
        });
        const raw = await service.getBulkMaintenanceUpdates(
          input.maintenanceIds.filter((id) => visible.has(id)),
        );
        // Mirror getMaintenance's per-maintenance audience filter (Item 3/5) so
        // this bulk endpoint can never leak logged-in/internal updates - or
        // author identity - to a caller who is not a manager of that
        // maintenance. The public status-page widget re-filters to `public` on
        // top; a trusted service call resolves as `manager` and sees all,
        // exactly as getMaintenance does.
        const updates: Record<string, MaintenanceUpdate[]> = {};
        await Promise.all(
          Object.entries(raw).map(async ([maintenanceId, list]) => {
            const audience = await resolveMaintenanceAudience({
              context: { user: context.user, auth: context.auth },
              maintenanceId,
            });
            updates[maintenanceId] = await resolveUserNames(
              scopeEditHistory(filterByAudience(list, audience), audience),
            );
          }),
        );
        return { updates };
      },
    ),

    getMaintenanceWindowsForRange: os.getMaintenanceWindowsForRange.handler(
      async ({ input }) => {
        // Time-range overlap read (includes completed, excludes cancelled).
        // Not cached: the [from, to] budget window is caller-specific and the
        // per-system active cache does not model a historical range.
        const maintenances = await service.getMaintenanceWindowsForRange({
          systemIds: input.systemIds,
          from: input.from,
          to: input.to,
        });
        return { maintenances };
      },
    ),

    createMaintenance: os.createMaintenance.handler(
      async ({ input, context }) => {
        // Drive the create through the reactive `maintenance` entity (§10.2):
        // `apply` performs the REAL `maintenances`/junction write (the plugin's
        // own db/tx) and returns the new reactive state; the deriver fires
        // `maintenance.created` from the resulting change. The id is generated
        // up front so the handle is keyed on it and the create's `prev`
        // snapshot correctly reads the not-yet-existing row as absent.
        const maintenanceId = crypto.randomUUID();
        let result!: Awaited<ReturnType<typeof service.createMaintenance>>;
        await writeMaintenanceEntity({
          handle: entityHandle,
          maintenanceId,
          opts: { actor: resolveActor(context.user) },
          apply: async () => {
            result = await service.createMaintenance(input, maintenanceId);
            return toMaintenanceEntityState(result);
          },
        });

        // Invalidate before signal so any frontend that refetches in
        // response sees fresh data. Mutation invariant in this file:
        // db.write → cache.invalidate (await) → signals.emit.
        await cache.invalidateForMutation({
          maintenanceId: result.id,
          systemIds: result.systemIds,
        });

        // Broadcast signal for realtime updates
        await signalService.broadcast(MAINTENANCE_UPDATED, {
          maintenanceId: result.id,
          systemIds: result.systemIds,
          action: "created",
        });

        // Send notifications to system subscribers
        const systemNames = await resolveSystemNames(result.systemIds);
        await notifyAffectedSystems({
          catalogClient,
          notificationClient,
          logger,
          maintenanceId: result.id,
          maintenanceTitle: result.title,
          description: result.description,
          startAt: result.startAt,
          endAt: result.endAt,
          systemIds: result.systemIds,
          systemNames,
          action: "created",
        });

        return result;
      },
    ),

    updateMaintenance: os.updateMaintenance.handler(
      async ({ input, context }) => {
        // Probe existence first so a missing maintenance still surfaces as
        // NOT_FOUND without driving an entity write.
        const exists = await service.getMaintenance(input.id);
        if (!exists) {
          throw new ORPCError("NOT_FOUND", {
            message: "Maintenance not found",
          });
        }

        // Newly ATTACHED systems need the same MANAGE the create.parent gate
        // demands; a global maintenance manager may reference any system.
        const denied = await findUnattachableSystems({
          user: context.user,
          auth: context.auth,
          previousSystemIds: exists.systemIds,
          nextSystemIds: input.systemIds,
          hasGlobalOverride: callerHasGlobalRule({
            user: context.user,
            qualifiedRuleId: qualifyAccessRuleId(
              maintenancePluginMetadata,
              maintenanceAccess.maintenance.manage,
            ),
          }),
        });
        if (denied.length > 0) {
          throw new ORPCError("FORBIDDEN", {
            message: `Access denied to catalog.system:${denied.join(", ")}`,
          });
        }

        // Drive the update through the reactive `maintenance` entity (§10.2);
        // `apply` performs the REAL update (the plugin's own db/tx) and returns
        // the new reactive state. The deriver fires `maintenance.updated` from
        // the resulting change.
        let result!: NonNullable<
          Awaited<ReturnType<typeof service.updateMaintenance>>
        >;
        await writeMaintenanceEntity({
          handle: entityHandle,
          maintenanceId: input.id,
          opts: { actor: resolveActor(context.user) },
          apply: async () => {
            const updated = await service.updateMaintenance(input);
            if (!updated) {
              throw new ORPCError("NOT_FOUND", {
                message: "Maintenance not found",
              });
            }
            result = updated;
            return toMaintenanceEntityState(result);
          },
        });

        await cache.invalidateForMutation({
          maintenanceId: result.id,
          systemIds: result.systemIds,
        });

        // Broadcast signal for realtime updates
        await signalService.broadcast(MAINTENANCE_UPDATED, {
          maintenanceId: result.id,
          systemIds: result.systemIds,
          action: "updated",
        });

        return result;
      },
    ),

    addUpdate: os.addUpdate.handler(async ({ input, context }) => {
      const userId =
        context.user && "id" in context.user ? context.user.id : undefined;

      // Get previous status before update for comparison
      const previousMaintenance = input.statusChange
        ? await service.getMaintenance(input.maintenanceId)
        : undefined;
      const previousStatus = previousMaintenance?.status;

      // Drive the update through the reactive `maintenance` entity (§10.2).
      // `apply` posts the update row + (optionally) flips status in the
      // plugin's own db/tx, then re-reads the post-write reactive state. The
      // deriver fires `maintenance.updated` purely from the entity diff; when
      // the status/window is unchanged, the diff is empty and no event fires.
      let result!: Awaited<ReturnType<typeof service.addUpdate>>;
      let maintenance: Awaited<ReturnType<typeof service.getMaintenance>>;
      await writeMaintenanceEntity({
        handle: entityHandle,
        maintenanceId: input.maintenanceId,
        opts: { actor: resolveActor(context.user) },
        apply: async () => {
          result = await service.addUpdate(input, userId);
          maintenance = await service.getMaintenance(input.maintenanceId);
          // The maintenance must exist (the update FK-references it); guard for
          // the type and to fail loudly if it vanished mid-write.
          if (!maintenance) {
            throw new ORPCError("NOT_FOUND", {
              message: "Maintenance not found",
            });
          }
          return toMaintenanceEntityState(maintenance);
        },
      });

      if (maintenance) {
        await cache.invalidateForMutation({
          maintenanceId: input.maintenanceId,
          systemIds: maintenance.systemIds,
        });

        // Determine action based on status change
        const action =
          input.statusChange === "completed" ? "closed" : "updated";

        await signalService.broadcast(MAINTENANCE_UPDATED, {
          maintenanceId: input.maintenanceId,
          systemIds: maintenance.systemIds,
          action,
        });

        // Notify subscribers on every update EXCEPT an internal-only operator
        // note: an internal update (Item 3/5) must NEVER reach system
        // subscribers. A status change picks the matching verb
        // (started / completed); a message-only update (no status change) still
        // reaches subscribers as an "updated" notification so the latest update
        // text is delivered rather than silently swallowed (mirrors incident).
        if (input.visibility !== "internal") {
          const isStatusChange =
            !!input.statusChange && previousStatus !== input.statusChange;

          // Determine notification action based on the actual status transition
          let notificationAction: "started" | "completed" | "updated";
          if (
            isStatusChange &&
            input.statusChange === "in_progress" &&
            previousStatus !== "in_progress"
          ) {
            notificationAction = "started";
          } else if (isStatusChange && input.statusChange === "completed") {
            notificationAction = "completed";
          } else {
            notificationAction = "updated";
          }

          const systemNames = await resolveSystemNames(maintenance.systemIds);
          await notifyAffectedSystems({
            catalogClient,
            notificationClient,
            logger,
            maintenanceId: input.maintenanceId,
            maintenanceTitle: maintenance.title,
            description: maintenance.description,
            startAt: maintenance.startAt,
            endAt: maintenance.endAt,
            systemIds: maintenance.systemIds,
            systemNames,
            action: notificationAction,
            updateMessage: input.message,
          });
        }
      }
      return result;
    }),

    editUpdate: os.editUpdate.handler(async ({ input, context }) => {
      // A caller who can only RESPOND (operate) edits just their own updates;
      // MANAGE (global or on this maintenance) edits any. The procedure's own
      // access rule is operate, so this is the handler-enforced half.
      const isManager = await resolveMaintenanceManage({
        context: { user: context.user, auth: context.auth },
        maintenanceId: input.maintenanceId,
      });
      if (!isManager) {
        const existing = await service.getMaintenance(input.maintenanceId);
        const target = existing?.updates.find((u) => u.id === input.id);
        if (!target) {
          throw new ORPCError("NOT_FOUND", { message: "Update not found" });
        }
        const userId =
          context.user && "id" in context.user ? context.user.id : undefined;
        if (
          !canEditMaintenanceUpdate({
            isManager,
            updateCreatedBy: target.createdBy,
            userId,
          })
        ) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "You can only edit updates you posted yourself. Editing another person's update needs Manage maintenances.",
          });
        }
      }
      // Drive the edit through the reactive `maintenance` entity: a
      // `statusChange` edit on the LATEST update re-derives the maintenance
      // status (service layer), so `apply` re-reads and returns the post-write
      // reactive state. Editing an update never re-notifies subscribers.
      let updateResult: MaintenanceUpdate | undefined;
      let maintenance: Awaited<ReturnType<typeof service.getMaintenance>>;
      await writeMaintenanceEntity({
        handle: entityHandle,
        maintenanceId: input.maintenanceId,
        opts: { actor: resolveActor(context.user) },
        apply: async () => {
          updateResult = await service.editUpdate(input);
          if (!updateResult) {
            throw new ORPCError("NOT_FOUND", { message: "Update not found" });
          }
          maintenance = await service.getMaintenance(input.maintenanceId);
          if (!maintenance) {
            throw new ORPCError("NOT_FOUND", {
              message: "Maintenance not found",
            });
          }
          return toMaintenanceEntityState(maintenance);
        },
      });
      if (!updateResult || !maintenance) {
        throw new ORPCError("NOT_FOUND", { message: "Update not found" });
      }

      await cache.invalidateForMutation({
        maintenanceId: input.maintenanceId,
        systemIds: maintenance.systemIds,
      });
      await signalService.broadcast(MAINTENANCE_UPDATED, {
        maintenanceId: input.maintenanceId,
        systemIds: maintenance.systemIds,
        action: "updated",
      });
      return updateResult;
    }),

    deleteUpdate: os.deleteUpdate.handler(async ({ input, context }) => {
      // Probe first: a no-op delete (missing maintenance/update) must NOT drive
      // an entity write. `getMaintenance` returns the FULL (unfiltered)
      // timeline, so the presence check is visibility-independent.
      const before = await service.getMaintenance(input.maintenanceId);
      if (!before || !before.updates.some((u) => u.id === input.id)) {
        return { success: false };
      }

      // Drive the delete through the reactive `maintenance` entity: deleting the
      // latest status-bearing update re-derives the maintenance status (service
      // layer), so `apply` re-reads and returns the post-write reactive state
      // and the deriver fires the right change event (symmetric with editUpdate).
      let maintenance: Awaited<ReturnType<typeof service.getMaintenance>>;
      await writeMaintenanceEntity({
        handle: entityHandle,
        maintenanceId: input.maintenanceId,
        opts: { actor: resolveActor(context.user) },
        apply: async () => {
          await service.deleteUpdate(input.id, input.maintenanceId);
          maintenance = await service.getMaintenance(input.maintenanceId);
          if (!maintenance) {
            throw new ORPCError("NOT_FOUND", {
              message: "Maintenance not found",
            });
          }
          return toMaintenanceEntityState(maintenance);
        },
      });
      if (maintenance) {
        await cache.invalidateForMutation({
          maintenanceId: input.maintenanceId,
          systemIds: maintenance.systemIds,
        });
        await signalService.broadcast(MAINTENANCE_UPDATED, {
          maintenanceId: input.maintenanceId,
          systemIds: maintenance.systemIds,
          action: "updated",
        });
      }
      return { success: true };
    }),

    closeMaintenance: os.closeMaintenance.handler(
      async ({ input, context }) => {
        const userId =
          context.user && "id" in context.user ? context.user.id : undefined;

        // Drive the close through the shared per-id helper. A missing
        // maintenance surfaces as NOT_FOUND.
        const outcome = await closeOneMaintenance({
          id: input.id,
          message: input.message,
          userId,
          actor: resolveActor(context.user),
        });
        if (outcome.status !== "completed" || !outcome.maintenance) {
          throw new ORPCError("NOT_FOUND", {
            message: "Maintenance not found",
          });
        }
        return outcome.maintenance;
      },
    ),

    deleteMaintenance: os.deleteMaintenance.handler(async ({ input, context }) => {
      // Shared per-id delete helper drives the reactive `maintenance` tombstone
      // (§10.2) + cache invalidate + signal. `success` tracks whether the row
      // actually existed and was deleted.
      const status = await deleteOneMaintenance({
        id: input.id,
        actor: resolveActor(context.user),
      });
      return { success: status === "deleted" };
    }),

    bulkDeleteMaintenances: os.bulkDeleteMaintenances.handler(
      async ({ input, context }) => {
        // The `bulkManage` instance-access mode pre-partitioned `input.ids`
        // into the caller's manageable subset and the denied remainder. A
        // missing partition means we cannot prove authorization, so treat the
        // whole batch as denied (fail closed).
        const partition = context.bulkAccess?.ids ?? {
          authorizedIds: [],
          deniedIds: input.ids,
        };
        const actor = resolveActor(context.user);
        const results: BulkMaintenanceActionResult[] = [];
        for (const id of partition.authorizedIds) {
          try {
            results.push({ id, status: await deleteOneMaintenance({ id, actor }) });
          } catch (error) {
            // Isolate per-id failures so one bad row never aborts the batch.
            logger.error(
              `bulkDeleteMaintenances: failed to delete maintenance ${id}`,
              error,
            );
            results.push({ id, status: "error" });
          }
        }
        for (const id of partition.deniedIds) {
          results.push({ id, status: "forbidden" });
        }
        return { results };
      },
    ),

    bulkCloseMaintenances: os.bulkCloseMaintenances.handler(
      async ({ input, context }) => {
        const userId =
          context.user && "id" in context.user ? context.user.id : undefined;
        const partition = context.bulkAccess?.ids ?? {
          authorizedIds: [],
          deniedIds: input.ids,
        };
        const actor = resolveActor(context.user);
        const results: BulkMaintenanceActionResult[] = [];
        for (const id of partition.authorizedIds) {
          try {
            const outcome = await closeOneMaintenance({
              id,
              message: input.message,
              userId,
              actor,
            });
            results.push({ id, status: outcome.status });
          } catch (error) {
            logger.error(
              `bulkCloseMaintenances: failed to close maintenance ${id}`,
              error,
            );
            results.push({ id, status: "error" });
          }
        }
        for (const id of partition.deniedIds) {
          results.push({ id, status: "forbidden" });
        }
        return { results };
      },
    ),

    hasActiveMaintenanceWithSuppression:
      os.hasActiveMaintenanceWithSuppression.handler(async ({ input }) => {
        const suppressed = await service.hasActiveMaintenanceWithSuppression(
          input.systemId,
        );
        return { suppressed };
      }),

    hasActiveMaintenance: os.hasActiveMaintenance.handler(async ({ input }) => {
      const active = await service.hasActiveMaintenance(input.systemId);
      return { active };
    }),

    addLink: os.addLink.handler(async ({ input }) => {
      const maintenance = await service.getMaintenance(input.maintenanceId);
      if (!maintenance) {
        throw new ORPCError("NOT_FOUND", { message: "Maintenance not found" });
      }
      const link = await service.addLink(input);
      await cache.invalidateForMutation({
        maintenanceId: maintenance.id,
        systemIds: maintenance.systemIds,
      });
      return link;
    }),

    updateLink: os.updateLink.handler(async ({ input }) => {
      const link = await service.updateLink(input);
      if (!link) {
        throw new ORPCError("NOT_FOUND", { message: "Link not found" });
      }
      const maintenance = await service.getMaintenance(input.maintenanceId);
      if (maintenance) {
        await cache.invalidateForMutation({
          maintenanceId: maintenance.id,
          systemIds: maintenance.systemIds,
        });
      }
      return link;
    }),

    removeLink: os.removeLink.handler(async ({ input }) => {
      const maintenanceId = await service.removeLink(
        input.id,
        input.maintenanceId,
      );
      if (!maintenanceId) {
        return { success: false };
      }
      const maintenance = await service.getMaintenance(maintenanceId);
      if (maintenance) {
        await cache.invalidateForMutation({
          maintenanceId,
          systemIds: maintenance.systemIds,
        });
      }
      return { success: true };
    }),
  });
}
