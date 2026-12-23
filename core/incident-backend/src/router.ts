import { canReadIncidentById } from "./reference-access";
import {
  keepReadableIncidents,
  keepReadableIncidentsBySystem,
} from "./system-read-filter";
import { ORPCError } from "@orpc/server";
import {
  incidentAccess,
  incidentContract,
  INCIDENT_UPDATED,
  parseIncidentReference,
  ListIncidentsInputSchema } from "@checkstack/incident-common";
import {
  readScopeOf,
  type EventBus,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import type { SignalService } from "@checkstack/signal-common";
import {
  emitHookOf,
  announceInTransaction,
  incidentChangedFields,
  type IncidentChange,
} from "./hooks";
import type { IncidentService } from "./service";
import {
  CatalogApi,
  callerHasGlobalRule,
  findUnattachableSystems,
} from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import {
  filterIdsByReadScope,
  type InferClient,
  Logger,
} from "@checkstack/common";
import {
  notifyAffectedSystems,
  removeIncidentFollowResource,
  upsertIncidentFollowResource,
} from "./notifications";
import type {
  IncidentUpdate,
  IncidentWithSystems,
  BulkIncidentActionResult,
} from "@checkstack/incident-common";
import type { IncidentCache } from "./cache";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import {
  writeIncidentEntity,
  removeIncidentEntity,
  toIncidentEntityState,
  type IncidentEntityState,
} from "./incident-entity";
import type { ProblemLinkHandle } from "@checkstack/problems-backend-api";
import { actorOf, linkProblemsToIncident, requireLinks } from "./problems";
import {
  resolveIncidentAudience,
  resolveIncidentManage,
  canEditIncidentUpdate,
  filterByAudience,
  scopeEditHistory,
} from "./read-visibility";

export interface IncidentRouterDeps {
  service: IncidentService;
  signalService: SignalService;
  /**
   * Distributed event bus used to emit the `incident.incident.*` and
   * `core.resource.*` lifecycle hooks on every write (alongside the realtime
   * `INCIDENT_UPDATED` signal), so backend consumers (e.g. SLO downtime
   * reconciliation) react with exactly-once `work-queue` delivery. Optional so
   * tests can omit it.
   */
  eventBus?: EventBus;
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<
    typeof import("@checkstack/notification-common").NotificationApi
  >;
  authClient: InferClient<typeof AuthApi>;
  logger: Logger;
  cache: IncidentCache;
  /** Resolver for the reactive `incident` entity (§10.1). Undefined in tests. */
  getIncidentEntity?: () => EntityHandle<IncidentEntityState> | undefined;
  /**
   * The `incident.incident` problem link handle (problems platform). Undefined
   * in tests that do not exercise problem links.
   */
  problemLinks?: ProblemLinkHandle;
}

export function createRouter({
  service,
  signalService,
  eventBus,
  catalogClient,
  notificationClient,
  authClient,
  logger,
  cache,
  getIncidentEntity,
  problemLinks,
}: IncidentRouterDeps) {
  const emitHook = emitHookOf({ eventBus });
  /**
   * Broadcast the realtime `INCIDENT_UPDATED` signal (frontend refetch) for a
   * COMMITTED incident change. The distributed lifecycle hooks
   * (`core.resource.*` + `incident.incident.*`) are NOT sent here: every write
   * records them through its own transaction (`announceInTransaction`, passed
   * to the service write), so they commit or roll back with it. A no-op
   * `updated` (no changed field) still refreshes open pages.
   */
  const broadcastIncidentChanged = async ({ change }: { change: IncidentChange }) => {
    const { incident } = change;
    const action =
      change.event === "updated"
        ? incident.status === "resolved" && change.changedFields.includes("status")
          ? "resolved"
          : "updated"
        : change.event;
    await signalService.broadcast({
      signal: INCIDENT_UPDATED,
      payload: { incidentId: incident.id, systemIds: incident.systemIds, action },
    });
  };
  /**
   * Resolve user IDs to profile names for a list of updates.
   * Falls back to "Unknown User" if the user cannot be found.
   */
  async function resolveUserNames(
    updates: IncidentUpdate[],
  ): Promise<IncidentUpdate[]> {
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
   * Resolve a single incident and run the full post-mutation sequence
   * (entity write → cache invalidate → signal → notify). Returns `"notFound"`
   * for a missing incident WITHOUT throwing, so the single-item handler (which
   * turns that into a 404) and the bulk handler (which records it as a per-id
   * outcome) share one code path.
   */
  async function resolveOneIncident({
    id,
    message,
    userId,
  }: {
    id: string;
    message?: string;
    userId?: string;
  }): Promise<{
    status: "resolved" | "notFound";
    incident?: IncidentWithSystems;
  }> {
    const existing = await service.getIncident(id);
    if (!existing) return { status: "notFound" };

    let resolved: IncidentWithSystems | undefined;
    await writeIncidentEntity({
      handle: getIncidentEntity?.(),
      incidentId: id,
      apply: async () => {
        resolved = await service.resolveIncident(id, message, userId, {
          // A resolve always writes a resolution timeline entry.
          inTransaction: announceInTransaction({
            emitHook,
            event: "updated",
            before: existing,
            extra: ["updates"],
          }),
        });
        // A race could delete the incident between probe and write; fall back
        // to the pre-write snapshot so the entity diff is a no-op.
        return toIncidentEntityState(resolved ?? existing);
      },
    });
    if (!resolved) return { status: "notFound" };

    await cache.invalidateForMutation({
      incidentId: resolved.id,
      systemIds: resolved.systemIds,
    });
    await broadcastIncidentChanged({
      change: {
        event: "updated",
        incident: resolved,
        // A resolve always writes a resolution timeline entry.
        changedFields: incidentChangedFields({
          before: existing,
          after: resolved,
          extra: ["updates"],
        }),
      },
    });
    const systemNames = await resolveSystemNames(resolved.systemIds);
    await notifyAffectedSystems({
      catalogClient,
      notificationClient,
      logger,
      incidentId: resolved.id,
      incidentTitle: resolved.title,
      systemIds: resolved.systemIds,
      systemNames,
      action: "resolved",
      severity: resolved.severity,
      updateMessage: message,
    });
    return { status: "resolved", incident: resolved };
  }

  /**
   * Delete a single incident + post-mutation sequence (entity tombstone →
   * cache invalidate → signal). Returns `"notFound"` when the row does not
   * exist, matching the single-item handler's historical `{ success: false }`.
   */
  async function deleteOneIncident(
    id: string,
  ): Promise<"deleted" | "notFound"> {
    const incident = await service.getIncident(id);
    if (!incident) return "notFound";

    let success = false;
    await removeIncidentEntity({
      handle: getIncidentEntity?.(),
      incidentId: id,
      apply: async () => {
        success = await service.deleteIncident(id, {
          inTransaction: announceInTransaction({ emitHook, event: "deleted" }),
        });
      },
    });
    if (!success) return "notFound";

    await cache.invalidateForMutation({
      incidentId: id,
      systemIds: incident.systemIds,
    });
    await broadcastIncidentChanged({ change: { event: "deleted", incident } });
    // Everyone's follows and mutes of the deleted incident go with it.
    await removeIncidentFollowResource({
      notificationClient,
      logger,
      incidentId: id,
    });
    // ... and so do its links to problems.
    try {
      await problemLinks?.deleteForObject({ objectId: id });
    } catch (error) {
      logger.warn(`Failed to remove the problem links of deleted incident ${id}:`, error);
    }
    return "deleted";
  }

  const os = implementContract(incidentContract);

  return os.router({
    listIncidents: os.listIncidents.handler(async ({ input: rawInput, context }) => {
      // The contract defaults only apply when an input object is sent.
      const { limit, offset, ...filters } = ListIncidentsInputSchema.parse(
        rawInput ?? {},
      );
      // The caller's read scope (global rule / team grants / private objects)
      // is applied inside the query, so the page and `total` are exact.
      const { items, total } = await service.listIncidentPage({
        filters,
        scope: readScopeOf({ context }),
        limit,
        offset,
      });
      return { items, total, limit, offset };
    }),

    resolveIncidentRefs: os.resolveIncidentRefs.handler(async ({ input, context }) => {
      // Existence is checked here; READ permission is the caller's read scope
      // (a bounded id list, so it is applied in memory). An id that fails
      // either test is simply absent from the response, so a deleted incident
      // and an unreadable one look identical to the caller.
      const existing = await service.findExistingIncidentIds(input.ids);
      const readable = filterIdsByReadScope({
        scope: readScopeOf({ context }),
        ids: existing,
      });
      return { incidents: readable.map((id) => ({ id })) };
    }),

    getIncident: os.getIncident.handler(async ({ input, context }) => {
      // `id` may be an `INC-<n>` reference: resolve it to the incident id and
      // re-apply the per-incident read gate to THAT id (the contract's idParam
      // check ran on the reference string; see reference-access.ts).
      let incidentId = input.id;
      const referencedNumber = parseIncidentReference(input.id);
      if (referencedNumber !== undefined) {
        const resolved = await service.findIncidentIdByNumber(referencedNumber);
        if (
          !resolved ||
          !(await canReadIncidentById({
            user: context.user,
            auth: context.auth,
            incidentId: resolved,
          }))
        ) {
          // Unknown and unreadable look the same: no existence oracle.
          return null;
        }
        incidentId = resolved;
      }
      const result = await cache.wrapIncident(incidentId, () =>
        service.getIncident(incidentId),
      );
      if (!result) {
        return null;
      }
      // Item 3/5: filter updates + hotlinks by the caller's audience SERVER-SIDE
      // (never CSS). The cache stores the full record; visibility is applied
      // per-request so an internal note or logged-in-only link never ships to an
      // anonymous or non-manager caller.
      const audience = await resolveIncidentAudience({
        context: { user: context.user, auth: context.auth },
        incidentId,
      });
      // User-name resolution stays outside the cache: it's a foreign-system
      // lookup with its own freshness needs and is cheap relative to the
      // incident query.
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

    getIncidentsForSystem: os.getIncidentsForSystem.handler(
      async ({ input, context }) => {
        const incidents = await cache.wrapSystem(input.systemId, () =>
          service.getIncidentsForSystem(input.systemId),
        );
        // The parent gate authorized the SYSTEM; a team-private incident on
        // it is still hidden from callers who cannot read that incident.
        return keepReadableIncidents({
          user: context.user,
          auth: context.auth,
          incidents,
        });
      },
    ),

    getBulkIncidentsForSystems: os.getBulkIncidentsForSystems.handler(
      async ({ input, context }) => {
        // Per-entity caching: each system's incidents are cached individually
        // so dashboards with overlapping (but non-identical) system sets share
        // cache entries. See ./cache.ts for the key/TTL/invalidation contract.
        const incidents: Record<
          string,
          Awaited<ReturnType<typeof service.getIncidentsForSystem>>
        > = {};
        await Promise.all(
          input.systemIds.map(async (systemId) => {
            incidents[systemId] = await cache.wrapSystem(systemId, () =>
              service.getIncidentsForSystem(systemId),
            );
          }),
        );
        // The parentRecord gate drops unreadable SYSTEMS after the handler;
        // team-private incidents on readable systems are dropped here, with
        // ONE batched readability check over every listed incident.
        return {
          incidents: await keepReadableIncidentsBySystem({
            user: context.user,
            auth: context.auth,
            incidentsBySystem: incidents,
          }),
        };
      },
    ),

    getBulkIncidentUpdates: os.getBulkIncidentUpdates.handler(
      async ({ input, context }) => {
        // The contract's `record` post-filter drops incidents the caller may
        // not read (private systems propagate in the platform decision).
        const raw = await service.getBulkIncidentUpdates(input.incidentIds);
        // Mirror getIncident's per-incident audience filter (Item 3/5) so this
        // bulk endpoint can never leak logged-in/internal updates - or author
        // identity - to a caller who is not a manager of that incident. The
        // public status-page widget re-filters to `public` on top; a trusted
        // service call resolves as `manager` and sees all, exactly as
        // getIncident does. Names are resolved per incident (batched within),
        // matching the single-incident read.
        const updates: Record<string, IncidentUpdate[]> = {};
        await Promise.all(
          Object.entries(raw).map(async ([incidentId, list]) => {
            const audience = await resolveIncidentAudience({
              context: { user: context.user, auth: context.auth },
              incidentId,
            });
            updates[incidentId] = await resolveUserNames(
              scopeEditHistory(filterByAudience(list, audience), audience),
            );
          }),
        );
        return { updates };
      },
    ),

    getActiveHealthOverrides: os.getActiveHealthOverrides.handler(
      async ({ input }) => {
        // Deliberately un-cached: this feeds live system-health derivation, so
        // an override must lift/apply the instant an incident is edited or
        // resolved. It is a single indexed join (see service), not an N+1.
        const overrides = await service.getActiveHealthOverrides(
          input.systemIds,
        );
        return { overrides };
      },
    ),

    createIncident: os.createIncident.handler(async ({ input, context }) => {
      const userId =
        context.user && "id" in context.user ? context.user.id : undefined;

      // `teamId` is consumed exclusively by autoAuthMiddleware (create-mode
      // ownership grant). Strip it here so it is never forwarded to the
      // service layer or written into the incident row. `fromProblemIds` is
      // handled here: the caller must read every problem BEFORE anything is
      // written (checked with the acting principal).
      const { teamId: _teamId, fromProblemIds, ...serviceInput } = input;
      const problemIds = fromProblemIds ?? [];
      if (problemIds.length > 0) {
        await requireLinks({ links: problemLinks }).assertReadable({
          problemIds,
          actor: actorOf({ user: context.user }),
        });
      }

      // Drive the create through the reactive `incident` entity (§10.1):
      // `apply` performs the REAL `incidents`/junction write (the plugin's own
      // db/tx) and returns the new reactive state; the deriver fires
      // `incident.created` from the resulting change. The id is generated up
      // front so the handle is keyed on it and the create's `prev` snapshot
      // correctly reads the not-yet-existing row as absent.
      const incidentId = crypto.randomUUID();
      let result!: Awaited<ReturnType<typeof service.createIncident>>;
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        apply: async () => {
          result = await service.createIncident(serviceInput, userId, incidentId, {
            inTransaction: announceInTransaction({ emitHook, event: "created" }),
          });
          return toIncidentEntityState(result);
        },
      });

      // Invalidate before signal so any frontend that refetches in response
      // sees fresh data. The mutation invariant for every handler in this
      // file is: db.write → cache.invalidate (await) → signals.emit.
      await cache.invalidateForMutation({
        incidentId: result.id,
        systemIds: result.systemIds,
      });

      // Broadcast signal for realtime updates
      await broadcastIncidentChanged({
        change: { event: "created", incident: result },
      });

      // Keep the follow resource's label current (follow lists show it).
      await upsertIncidentFollowResource({
        notificationClient,
        logger,
        incidentId: result.id,
        title: result.title,
      });

      // Notify followers of the incident, its systems and their groups
      const systemNames = await resolveSystemNames(result.systemIds);
      await notifyAffectedSystems({
        catalogClient,
        notificationClient,
        logger,
        incidentId: result.id,
        incidentTitle: result.title,
        systemIds: result.systemIds,
        systemNames,
        action: "created",
        severity: result.severity,
        updateMessage: input.initialMessage,
      });

      // Link the problems it was opened from. The problem details go only into
      // an INTERNAL update; the public title and messages stay system-level.
      if (problemIds.length > 0) {
        await linkProblemsToIncident({
          links: requireLinks({ links: problemLinks }),
          service,
          incident: result,
          problemIds,
          actor: actorOf({ user: context.user }),
          verb: "opened",
          userId,
        });
        await cache.invalidateForMutation({
          incidentId: result.id,
          systemIds: result.systemIds,
        });
      }

      return result;
    }),

    linkProblems: os.linkProblems.handler(async ({ input, context }) => {
      const links = requireLinks({ links: problemLinks });
      const actor = actorOf({ user: context.user });
      const incident = await service.getIncident(input.incidentId);
      if (!incident) {
        throw notFound({ what: "Incident" });
      }
      await links.assertReadable({ problemIds: input.problemIds, actor });
      const userId =
        context.user && "id" in context.user ? context.user.id : undefined;
      const linked = await linkProblemsToIncident({
        links,
        service,
        incident,
        problemIds: input.problemIds,
        actor,
        verb: "linked",
        userId,
        // Linking problems posts an internal timeline entry: an update of the
        // incident, recorded in that write's transaction.
        inTransaction: announceInTransaction({
          emitHook,
          event: "updated",
          extra: ["updates"],
        }),
      });
      if (linked > 0) {
        await cache.invalidateForMutation({
          incidentId: incident.id,
          systemIds: incident.systemIds,
        });
        await broadcastIncidentChanged({
          change: {
            event: "updated",
            incident,
            // Linking problems posts an internal timeline entry.
            changedFields: ["updates"],
          },
        });
      }
      return { linked };
    }),

    unlinkProblem: os.unlinkProblem.handler(async ({ input, context }) => {
      const links = requireLinks({ links: problemLinks });
      const actor = actorOf({ user: context.user });
      await links.assertReadable({ problemIds: [input.problemId], actor });
      const linked = await links.listLinked({ objectId: input.incidentId, actor });
      if (!linked.some((problem) => problem.id === input.problemId)) {
        return { success: false };
      }
      await links.unlink({ problemId: input.problemId, objectId: input.incidentId });
      return { success: true };
    }),

    updateIncident: os.updateIncident.handler(async ({ input, context }) => {
      // Probe existence first so a missing incident still surfaces as
      // NOT_FOUND without driving an entity write.
      const exists = await service.getIncident(input.id);
      if (!exists) {
        throw notFound({ what: "Incident" });
      }

      // Newly ATTACHED systems need the same MANAGE the create.parent gate
      // demands; a global incident manager may reference any system.
      const denied = await findUnattachableSystems({
        user: context.user,
        auth: context.auth,
        previousSystemIds: exists.systemIds,
        nextSystemIds: input.systemIds,
        hasGlobalOverride: callerHasGlobalRule({
          user: context.user,
          qualifiedRuleId: incidentAccess.incident.manage.qualifiedId,
        }),
      });
      if (denied.length > 0) {
        throw new ORPCError("FORBIDDEN", {
          message: `Access denied to catalog.system:${denied.join(", ")}`,
        });
      }

      // Drive the update through the reactive `incident` entity (§10.1);
      // `apply` performs the REAL update (the plugin's own db/tx) and returns
      // the new reactive state. The deriver fires `incident.updated` (or
      // `incident.resolved` on a resolution) from the resulting change.
      let result!: NonNullable<Awaited<ReturnType<typeof service.updateIncident>>>;
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId: input.id,
        apply: async () => {
          const updated = await service.updateIncident(input, {
            inTransaction: announceInTransaction({
              emitHook,
              event: "updated",
              before: exists,
            }),
          });
          if (!updated) {
            throw notFound({ what: "Incident" });
          }
          result = updated;
          return toIncidentEntityState(result);
        },
      });

      await cache.invalidateForMutation({
        incidentId: result.id,
        systemIds: result.systemIds,
      });

      // Broadcast signal for realtime updates
      await broadcastIncidentChanged({
        change: {
          event: "updated",
          incident: result,
          changedFields: incidentChangedFields({ before: exists, after: result }),
        },
      });

      if (result.title !== exists.title) {
        await upsertIncidentFollowResource({
          notificationClient,
          logger,
          incidentId: result.id,
          title: result.title,
        });
      }

      // Notify followers of the incident, its systems and their groups
      const systemNames = await resolveSystemNames(result.systemIds);
      await notifyAffectedSystems({
        catalogClient,
        notificationClient,
        logger,
        incidentId: result.id,
        incidentTitle: result.title,
        systemIds: result.systemIds,
        systemNames,
        action: "updated",
        severity: result.severity,
      });

      return result;
    }),

    addUpdate: os.addUpdate.handler(async ({ input, context }) => {
      const userId =
        context.user && "id" in context.user ? context.user.id : undefined;

      // The incident as it was: reopening detection and the lifecycle diff.
      const previousIncident = await service.getIncident(input.incidentId);
      const previousStatus = previousIncident?.status;

      // Drive the update through the reactive `incident` entity (§10.1).
      // `apply` posts the update row + (optionally) flips status in the
      // plugin's own db/tx, then re-reads the post-write reactive state. The
      // deriver fires `incident.resolved` on a transition to resolved,
      // otherwise `incident.updated` — purely from the entity diff (so the
      // `statusChange` branch collapses into the single driven write). When
      // the status is unchanged, the diff is empty and no event fires.
      let result!: Awaited<ReturnType<typeof service.addUpdate>>;
      let incident: Awaited<ReturnType<typeof service.getIncident>>;
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId: input.incidentId,
        apply: async () => {
          result = await service.addUpdate(input, userId, {
            inTransaction: announceInTransaction({
              emitHook,
              event: "updated",
              before: previousIncident,
              extra: ["updates"],
            }),
          });
          incident = await service.getIncident(input.incidentId);
          // The incident must exist (the update FK-references it); guard for
          // the type and to fail loudly if it vanished mid-write.
          if (!incident) {
            throw notFound({ what: "Incident" });
          }
          return toIncidentEntityState(incident);
        },
      });

      if (incident) {
        await cache.invalidateForMutation({
          incidentId: input.incidentId,
          systemIds: incident.systemIds,
        });

        await broadcastIncidentChanged({
          change: {
            event: "updated",
            incident,
            changedFields: previousIncident
              ? incidentChangedFields({
                  before: previousIncident,
                  after: incident,
                  extra: ["updates"],
                })
              : ["updates"],
          },
        });

        // Notify followers on every update EXCEPT an internal-only operator
        // note: an internal update (Item 3/5) must NEVER reach
        // followers. A status change picks the matching verb
        // (resolved / reopened); a message-only update (no status change) still
        // reaches followers as an "updated" notification so the latest update
        // text is delivered rather than silently swallowed.
        if (input.visibility !== "internal") {
          const isStatusChange =
            !!input.statusChange && previousStatus !== input.statusChange;

          // Determine notification action based on status transition
          let notificationAction: "resolved" | "reopened" | "updated";
          if (isStatusChange && input.statusChange === "resolved") {
            notificationAction = "resolved";
          } else if (isStatusChange && previousStatus === "resolved") {
            // Reopening: was resolved, now not resolved
            notificationAction = "reopened";
          } else {
            notificationAction = "updated";
          }

          const systemNames = await resolveSystemNames(incident.systemIds);
          await notifyAffectedSystems({
            catalogClient,
            notificationClient,
            logger,
            incidentId: input.incidentId,
            incidentTitle: incident.title,
            systemIds: incident.systemIds,
            systemNames,
            action: notificationAction,
            severity: incident.severity,
            updateMessage: input.message,
          });
        }
      }

      return result;
    }),

    editUpdate: os.editUpdate.handler(async ({ input, context }) => {
      // A caller who can only RESPOND (operate) edits just their own updates;
      // MANAGE (global or on this incident) edits any. The procedure's own
      // access rule is operate, so this is the handler-enforced half.
      const isManager = await resolveIncidentManage({
        context: { user: context.user, auth: context.auth },
        incidentId: input.incidentId,
      });
      if (!isManager) {
        const existing = await service.getIncident(input.incidentId);
        const target = existing?.updates.find((u) => u.id === input.id);
        if (!target) {
          throw notFound({ what: "Update" });
        }
        const userId =
          context.user && "id" in context.user ? context.user.id : undefined;
        if (
          !canEditIncidentUpdate({
            isManager,
            updateCreatedBy: target.createdBy,
            userId,
          })
        ) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "You can only edit updates you posted yourself. Editing another person's update needs Manage incidents.",
          });
        }
      }
      // Drive the edit through the reactive `incident` entity: a `statusChange`
      // edit on the LATEST update re-derives the incident status (service
      // layer), so `apply` re-reads and returns the post-write reactive state
      // and the deriver fires the right change event. Editing an update never
      // re-notifies followers (only status transitions via addUpdate do).
      const before = await service.getIncident(input.incidentId);
      let updateResult: IncidentUpdate | undefined;
      let incident: Awaited<ReturnType<typeof service.getIncident>>;
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId: input.incidentId,
        apply: async () => {
          updateResult = await service.editUpdate(input, {
            inTransaction: announceInTransaction({
              emitHook,
              event: "updated",
              before,
              extra: ["updates"],
            }),
          });
          if (!updateResult) {
            throw notFound({ what: "Update" });
          }
          incident = await service.getIncident(input.incidentId);
          if (!incident) {
            throw notFound({ what: "Incident" });
          }
          return toIncidentEntityState(incident);
        },
      });
      if (!updateResult || !incident) {
        throw notFound({ what: "Update" });
      }

      await cache.invalidateForMutation({
        incidentId: input.incidentId,
        systemIds: incident.systemIds,
      });
      await broadcastIncidentChanged({
        change: {
          event: "updated",
          incident,
          changedFields: before
            ? incidentChangedFields({ before, after: incident, extra: ["updates"] })
            : ["updates"],
        },
      });
      return updateResult;
    }),

    deleteUpdate: os.deleteUpdate.handler(async ({ input }) => {
      // Probe first: a no-op delete (missing incident/update) must NOT drive an
      // entity write. `getIncident` returns the FULL (unfiltered) timeline, so
      // the presence check is visibility-independent.
      const before = await service.getIncident(input.incidentId);
      if (!before || !before.updates.some((u) => u.id === input.id)) {
        return { success: false };
      }

      // Drive the delete through the reactive `incident` entity: deleting the
      // latest status-bearing update re-derives the incident status (service
      // layer), so `apply` re-reads and returns the post-write reactive state
      // and the deriver fires the right change event (symmetric with editUpdate).
      let incident: Awaited<ReturnType<typeof service.getIncident>>;
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId: input.incidentId,
        apply: async () => {
          await service.deleteUpdate(input.id, input.incidentId, {
            inTransaction: announceInTransaction({
              emitHook,
              event: "updated",
              before,
              extra: ["updates"],
            }),
          });
          incident = await service.getIncident(input.incidentId);
          if (!incident) {
            throw notFound({ what: "Incident" });
          }
          return toIncidentEntityState(incident);
        },
      });
      if (incident) {
        await cache.invalidateForMutation({
          incidentId: input.incidentId,
          systemIds: incident.systemIds,
        });
        await broadcastIncidentChanged({
          change: {
            event: "updated",
            incident,
            changedFields: incidentChangedFields({
              before,
              after: incident,
              extra: ["updates"],
            }),
          },
        });
      }
      return { success: true };
    }),

    resolveIncident: os.resolveIncident.handler(async ({ input, context }) => {
      const userId =
        context.user && "id" in context.user ? context.user.id : undefined;

      // Drive the resolve through the shared per-id helper (entity write →
      // cache → signal → notify). A missing incident surfaces as NOT_FOUND.
      const outcome = await resolveOneIncident({
        id: input.id,
        message: input.message,
        userId,
      });
      if (outcome.status !== "resolved" || !outcome.incident) {
        throw notFound({ what: "Incident" });
      }
      return outcome.incident;
    }),

    deleteIncident: os.deleteIncident.handler(async ({ input }) => {
      // Shared per-id delete helper drives the reactive `incident` tombstone
      // (§10.1) + cache invalidate + signal. `success` tracks whether the row
      // actually existed and was deleted.
      const status = await deleteOneIncident(input.id);
      return { success: status === "deleted" };
    }),

    bulkDeleteIncidents: os.bulkDeleteIncidents.handler(
      async ({ input, context }) => {
        // The `bulk` instance-access mode pre-partitioned `input.ids`
        // into the caller's manageable subset and the denied remainder. A
        // missing partition means we cannot prove authorization, so treat the
        // whole batch as denied (fail closed) rather than acting on any id.
        const partition = context.bulkAccess?.ids ?? {
          authorizedIds: [],
          deniedIds: input.ids,
        };
        const results: BulkIncidentActionResult[] = [];
        for (const id of partition.authorizedIds) {
          try {
            results.push({ id, status: await deleteOneIncident(id) });
          } catch (error) {
            // Isolate per-id failures so one bad row never aborts the batch.
            logger.error(
              `bulkDeleteIncidents: failed to delete incident ${id}`,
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

    bulkResolveIncidents: os.bulkResolveIncidents.handler(
      async ({ input, context }) => {
        const userId =
          context.user && "id" in context.user ? context.user.id : undefined;
        const partition = context.bulkAccess?.ids ?? {
          authorizedIds: [],
          deniedIds: input.ids,
        };
        const results: BulkIncidentActionResult[] = [];
        for (const id of partition.authorizedIds) {
          try {
            const outcome = await resolveOneIncident({
              id,
              message: input.message,
              userId,
            });
            results.push({ id, status: outcome.status });
          } catch (error) {
            logger.error(
              `bulkResolveIncidents: failed to resolve incident ${id}`,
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

    hasActiveIncidentWithSuppression:
      os.hasActiveIncidentWithSuppression.handler(async ({ input }) => {
        const suppressed = await service.hasActiveIncidentWithSuppression(
          input.systemId,
        );
        return { suppressed };
      }),

    addLink: os.addLink.handler(async ({ input }) => {
      // Verify incident exists so the FK violation surfaces as NOT_FOUND.
      const incident = await service.getIncident(input.incidentId);
      if (!incident) {
        throw notFound({ what: "Incident" });
      }
      const link = await service.addLink(input, {
        inTransaction: announceInTransaction({
          emitHook,
          event: "updated",
          extra: ["links"],
        }),
      });
      await cache.invalidateForMutation({
        incidentId: incident.id,
        systemIds: incident.systemIds,
      });
      return link;
    }),

    updateLink: os.updateLink.handler(async ({ input }) => {
      const link = await service.updateLink(input, {
        inTransaction: announceInTransaction({
          emitHook,
          event: "updated",
          extra: ["links"],
        }),
      });
      if (!link) {
        throw notFound({ what: "Link" });
      }
      const incident = await service.getIncident(input.incidentId);
      if (incident) {
        await cache.invalidateForMutation({
          incidentId: incident.id,
          systemIds: incident.systemIds,
        });
      }
      return link;
    }),

    removeLink: os.removeLink.handler(async ({ input }) => {
      const incidentId = await service.removeLink(input.id, input.incidentId, {
        inTransaction: announceInTransaction({
          emitHook,
          event: "updated",
          extra: ["links"],
        }),
      });
      if (!incidentId) {
        return { success: false };
      }
      const incident = await service.getIncident(incidentId);
      if (incident) {
        await cache.invalidateForMutation({
          incidentId,
          systemIds: incident.systemIds,
        });
      }
      return { success: true };
    }),
  });
}
