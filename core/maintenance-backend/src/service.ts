import {
  eq,
  and,
  or,
  ne,
  not,
  inArray,
  gt,
  asc,
  desc,
  isNotNull,
  lte,
  gte,
  ilike,
  count,
  sql,
} from "drizzle-orm";
import {
  emitResourceLifecycle,
  readScopeSql,
  withScopedTransaction,
  containsPattern,
  type EmitHookFn,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { ReadScope } from "@checkstack/common";
import type {
  SafeDatabase,
  ScopedQueryRunner,
} from "@checkstack/backend-api";
import * as schema from "./schema";
import {
  effectiveStatusPredicate,
  withEffectiveStatus,
} from "./effective-status";
import {
  maintenances,
  maintenanceSystems,
  maintenanceUpdates,
  maintenanceLinks,
} from "./schema";
import {
  isOrderedWindow,
  maintenanceHooks,
  maintenanceResourceTypes,
  WINDOW_ORDER_MESSAGE,
} from "@checkstack/maintenance-common";
import { ORPCError } from "@orpc/server";
import { actualEndOf } from "./actual-end";
import {
  automaticTransitionTime,
  isPutBackToScheduled,
  statusFromTimeline,
} from "./reschedule";
import { classifyWindowTransition } from "./window-transition";
import type {
  MaintenanceWithSystems,
  MaintenanceDetail,
  MaintenanceUpdate,
  MaintenanceLink,
  AddMaintenanceLinkInput,
  UpdateMaintenanceLinkInput,
  CreateMaintenanceInput,
  UpdateMaintenanceInput,
  AddMaintenanceUpdateInput,
  EditMaintenanceUpdateInput,
  MaintenanceStatus,
  MaintenanceUpdateEditSnapshot,
} from "@checkstack/maintenance-common";

type Db = SafeDatabase<typeof schema>;

/** The transaction handle drizzle hands to `db.transaction(async (tx) => ...)`. */
type MaintenanceTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function generateId(): string {
  return crypto.randomUUID();
}

/**
 * The changed fields of a write that may also have flipped the stored status:
 * `status` is added only when the flip really changed it (a status update that
 * restates the current status changes the timeline, not the header).
 */
function statusFlipFields({
  flip,
  base,
}: {
  flip: StatusFlip | undefined;
  base: string[];
}): string[] {
  const withStatus = flip && flip.from !== flip.to ? ["status"] : [];
  return [...new Set([...base, ...withStatus])];
}

/**
 * A committed status change of one window, captured inside the transaction that
 * made it (so `systemIds`, `startAt` and `endAt` are the values at the flip).
 * It is announced inside that same transaction (outbox hook).
 */
interface StatusFlip {
  maintenanceId: string;
  from: MaintenanceStatus;
  to: MaintenanceStatus;
  systemIds: string[];
  startAt: Date;
  endAt: Date;
}

/**
 * Derive a maintenance's header status from its timeline: the `statusChange` of
 * the MOST RECENT status-bearing update (message-only updates are ignored), so
 * the header always follows the newest update that actually declared a status.
 * Which update that is after new times put the window back to `scheduled`:
 * {@link statusFromTimeline}. Returns undefined when no update carries a status.
 *
 * Locks the window row, so the job cannot flip the status between this read and
 * the write that follows from it. Runs on the passed `tx` so an edit/delete re-derivation is atomic with the write that triggered it.
 * Centralized so `editUpdate` and `deleteUpdate` can never diverge on how
 * "current status" is resolved.
 */
async function deriveStatusFromTimeline(
  tx: MaintenanceTx,
  maintenanceId: string,
): Promise<MaintenanceStatus | undefined> {
  const [window] = await tx
    .select({ rescheduledAt: maintenances.rescheduledAt })
    .from(maintenances)
    .where(eq(maintenances.id, maintenanceId))
    .for("update");
  const rows = await tx
    .select({
      id: maintenanceUpdates.id,
      statusChange: maintenanceUpdates.statusChange,
      createdAt: maintenanceUpdates.createdAt,
      editHistory: maintenanceUpdates.editHistory,
    })
    .from(maintenanceUpdates)
    .where(
      and(
        eq(maintenanceUpdates.maintenanceId, maintenanceId),
        isNotNull(maintenanceUpdates.statusChange),
      ),
    );
  return statusFromTimeline({
    entries: rows.flatMap(({ statusChange, ...entry }) =>
      statusChange ? [{ ...entry, statusChange }] : [],
    ),
    rescheduledAt: window?.rescheduledAt ?? null,
  });
}

/** Refuse a window that does not end after it starts, for every writer. */
function assertOrderedWindow(window: { startAt: Date; endAt: Date }): void {
  if (!isOrderedWindow(window)) {
    throw new ORPCError("BAD_REQUEST", { message: WINDOW_ORDER_MESSAGE });
  }
}

/** What closing a window did: closed it, or why it was left alone. */
export type CloseOutcome = "closed" | "alreadyCompleted" | "cancelled";

/** A window the status-transition job has to start or complete. */
export type DueMaintenance = MaintenanceWithSystems & {
  /** When the transition counts as having happened. */
  transitionAt: Date;
  /** The stored status and reschedule time it was read with. */
  storedStatus: MaintenanceStatus;
  rescheduledAt: Date | null;
};

/** Filters shared by the maintenance list and its id-only twin. */
export interface MaintenanceListFilters {
  /** Only these ids. */
  ids?: string[];
  status?: MaintenanceStatus;
  systemId?: string;
  includeCompleted?: boolean;
  /** Case-insensitive substring match on the title (SQL ILIKE). */
  query?: string;
}

/**
 * Status and title predicates. Mirrors the incident plugin's `includeResolved`:
 * an explicit `status` wins; otherwise completed maintenances are hidden unless
 * `includeCompleted` is set, so the default list shows only active / upcoming
 * windows.
 */
function buildMaintenanceListFilter({
  filters,
  now,
}: {
  filters?: MaintenanceListFilters;
  now: Date;
}) {
  // Filter by the EFFECTIVE status (see effective-status.ts): a window whose
  // start passed is "in progress" even while the stored status still says
  // "scheduled", and an elapsed window is "completed".
  const statusFilter = filters?.status
    ? effectiveStatusPredicate({ status: filters.status, now })
    : filters?.includeCompleted
      ? undefined
      : not(effectiveStatusPredicate({ status: "completed", now }));
  const queryTerm = filters?.query?.trim();
  const titleFilter = queryTerm
    ? ilike(
        maintenances.title,
        containsPattern(queryTerm),
      )
    : undefined;
  return { statusFilter, titleFilter };
}

export class MaintenanceService {
  constructor(private db: Db) {}

  /** Set by {@link attachHooks} once plugins are ready; absent in unit tests. */
  private emitHook: EmitHookFn | undefined;
  private hookLogger: Logger | undefined;

  /**
   * Bind the hook emitter. Every committed write of this service announces its
   * `core.resource.*` lifecycle event and, when it flips the stored status, the
   * `maintenance.window.started|ended` hook. The router, the automation
   * actions, the AI tools and the status-transition job all write through this
   * service, so the paths cannot drift. Before this is called a write announces
   * nothing.
   */
  attachHooks({
    emitHook,
    logger,
  }: {
    emitHook: EmitHookFn;
    logger: Logger;
  }): void {
    this.emitHook = emitHook;
    this.hookLogger = logger;
  }

  /**
   * Announce a write as a resource lifecycle event (an outbox hook: recorded
   * through the write's own `tx`, so it commits or rolls back with the write,
   * and relayed with retry). Call it as the LAST statement of the transaction.
   */
  private async announceLifecycle({
    tx,
    event,
    ids,
    changedFields,
  }: {
    /** The transaction doing the write: the event commits or rolls back with it. */
    tx: MaintenanceTx;
    event: "created" | "updated" | "deleted";
    ids: readonly string[];
    changedFields?: readonly string[];
  }): Promise<void> {
    const emitHook = this.emitHook;
    if (!emitHook) return;
    {
      switch (event) {
        case "created": {
          await emitResourceLifecycle({
            emitHook,
            tx,
            event: "created",
            resourceType: maintenanceResourceTypes.maintenance,
            ids,
          });
          break;
        }
        case "updated": {
          await emitResourceLifecycle({
            emitHook,
            tx,
            event: "updated",
            resourceType: maintenanceResourceTypes.maintenance,
            ids,
            changedFields,
          });
          break;
        }
        case "deleted": {
          await emitResourceLifecycle({
            emitHook,
            tx,
            event: "deleted",
            resourceType: maintenanceResourceTypes.maintenance,
            ids,
          });
          break;
        }
      }
    }
  }

  /**
   * Announce the window moment of a status flip (`started` / `ended`), if the
   * flip is one, through the flip's own `tx` (same transaction as the status
   * write and the lifecycle event). The flip was made under a row lock, so only
   * the writer that actually changed the status gets here: a retried job or a
   * second pod reads the new status and flips nothing.
   */
  private async announceWindowFlip({
    tx,
    flip,
    occurredAt,
  }: {
    tx: MaintenanceTx;
    flip: StatusFlip | undefined;
    occurredAt?: Date;
  }): Promise<void> {
    const emitHook = this.emitHook;
    if (!emitHook || !flip) return;
    const moment = classifyWindowTransition({ from: flip.from, to: flip.to });
    if (!moment) return;
    const base = {
      maintenanceId: flip.maintenanceId,
      systemIds: flip.systemIds,
      startAt: flip.startAt.toISOString(),
      endAt: flip.endAt.toISOString(),
      status: flip.to,
    };
    {
      await (moment === "started"
        ? emitHook({ hook: maintenanceHooks.windowStarted, payload: base, tx, occurredAt })
        : emitHook({
            hook: maintenanceHooks.windowEnded,
            payload: { ...base, endedEarly: Date.now() < flip.endAt.getTime() },
            tx,
            occurredAt,
          }));
    }
  }

  /**
   * Set a window's stored status inside `tx` and report the flip. The row is
   * locked (`FOR UPDATE`) before the previous status is read, so two writers
   * racing to the same status serialize: the first flips it, the second reads
   * the new status and reports no change. Returns undefined when the row does
   * not exist.
   */
  private async flipStatus({
    tx,
    maintenanceId,
    to,
  }: {
    tx: MaintenanceTx;
    maintenanceId: string;
    to: MaintenanceStatus;
  }): Promise<StatusFlip | undefined> {
    const [locked] = await tx
      .select({
        status: maintenances.status,
        startAt: maintenances.startAt,
        endAt: maintenances.endAt,
      })
      .from(maintenances)
      .where(eq(maintenances.id, maintenanceId))
      .for("update");
    if (!locked) return undefined;
    await tx
      .update(maintenances)
      .set({ status: to, updatedAt: new Date() })
      .where(eq(maintenances.id, maintenanceId));
    const systemsById = await this.getSystemsByMaintenance(tx, [maintenanceId]);
    const systemIds = systemsById.get(maintenanceId) ?? [];
    return {
      maintenanceId,
      from: locked.status,
      to,
      systemIds,
      startAt: locked.startAt,
      endAt: locked.endAt,
    };
  }

  /**
   * Read the system associations for a set of maintenance ids in ONE set-based
   * `inArray` query and group them by maintenanceId. Runs on the passed runner
   * (the scoped db OR a batching `tx`), so callers that already hold a
   * transaction reuse its single `SET LOCAL search_path`. Replaces the former
   * per-row N+1 loop used by the list/for-system reads.
   */
  private async getSystemsByMaintenance(
    runner: ScopedQueryRunner<typeof schema>,
    maintenanceIds: string[],
  ): Promise<Map<string, string[]>> {
    const byMaintenance = new Map<string, string[]>();
    if (maintenanceIds.length === 0) return byMaintenance;

    const systemRows = await runner
      .select({
        maintenanceId: maintenanceSystems.maintenanceId,
        systemId: maintenanceSystems.systemId,
      })
      .from(maintenanceSystems)
      .where(inArray(maintenanceSystems.maintenanceId, maintenanceIds));

    for (const r of systemRows) {
      const list = byMaintenance.get(r.maintenanceId);
      if (list) list.push(r.systemId);
      else byMaintenance.set(r.maintenanceId, [r.systemId]);
    }
    return byMaintenance;
  }

  /**
   * The systems each of these maintenances is attached to (one set-based
   * query): the `parentsOf` half of the team-access inheritance edge.
   * Maintenances with no systems are absent from the map.
   */
  async listSystemIdsByMaintenance(
    maintenanceIds: string[],
  ): Promise<Map<string, string[]>> {
    return this.getSystemsByMaintenance(this.db, maintenanceIds);
  }

  /**
   * The maintenances attached to each of these systems (one set-based query):
   * the `childrenOf` half of the team-access inheritance edge. Systems with no
   * maintenance are absent from the map.
   */
  async listMaintenanceIdsBySystems(
    systemIds: string[],
  ): Promise<Map<string, string[]>> {
    const bySystem = new Map<string, string[]>();
    if (systemIds.length === 0) return bySystem;
    const rows = await withScopedTransaction({
      db: this.db,
      run: (tx) =>
        tx
          .select({
            systemId: maintenanceSystems.systemId,
            maintenanceId: maintenanceSystems.maintenanceId,
          })
          .from(maintenanceSystems)
          .where(inArray(maintenanceSystems.systemId, [...new Set(systemIds)])),
    });
    for (const r of rows) {
      const list = bySystem.get(r.systemId);
      if (list) list.push(r.maintenanceId);
      else bySystem.set(r.systemId, [r.maintenanceId]);
    }
    return bySystem;
  }

  /**
   * Ids of the IN-PROGRESS maintenances covering any of these systems, in one
   * set-based query. Powers the automation outcome condition "System is in
   * maintenance".
   */
  async listInProgressMaintenanceIdsForSystems(
    systemIds: ReadonlyArray<string>,
  ): Promise<string[]> {
    if (systemIds.length === 0) return [];
    const rows = await withScopedTransaction({
      db: this.db,
      run: (tx) =>
        tx
          .selectDistinct({ id: maintenances.id })
          .from(maintenances)
          .innerJoin(
            maintenanceSystems,
            eq(maintenanceSystems.maintenanceId, maintenances.id),
          )
          .where(
            and(
              inArray(maintenanceSystems.systemId, [...new Set(systemIds)]),
              effectiveStatusPredicate({
                status: "in_progress",
                now: new Date(),
              }),
            ),
          ),
    });
    return rows.map((row) => row.id);
  }

  /**
   * The maintenance window of this system to check an automation against: the
   * one that started last (with `endedOnly`: that is over), else the next one
   * that is planned. Canceled windows never started and come last.
   */
  async latestMaintenanceIdForSystem({
    systemId,
    endedOnly = false,
  }: {
    systemId: string;
    endedOnly?: boolean;
  }): Promise<string | undefined> {
    const now = new Date();
    const [row] = await withScopedTransaction({
      db: this.db,
      run: (tx) =>
        tx
          .select({ id: maintenances.id })
          .from(maintenances)
          .innerJoin(
            maintenanceSystems,
            eq(maintenanceSystems.maintenanceId, maintenances.id),
          )
          .where(
            and(
              eq(maintenanceSystems.systemId, systemId),
              endedOnly
                ? effectiveStatusPredicate({ status: "completed", now })
                : undefined,
            ),
          )
          .orderBy(
            asc(eq(maintenances.status, "cancelled")),
            desc(lte(maintenances.startAt, now)),
            sql`abs(extract(epoch from (${maintenances.startAt} - ${now.toISOString()}::timestamp)))`,
          )
          .limit(1),
    });
    return row?.id;
  }

  /**
   * List maintenances with optional filters
   */
  async listMaintenances(filters?: MaintenanceListFilters & {
    /** Only these maintenance ids (used to load the rows of one page). */
    ids?: string[];
    /** Max rows, latest start first. Unset is unbounded (internal callers only; the RPC always pages). */
    limit?: number;
    /** Rows to skip (only with `limit`; ordering is `startAt desc, id desc`). */
    offset?: number;
  }): Promise<MaintenanceWithSystems[]> {
    const now = new Date();
    const { statusFilter, titleFilter } = buildMaintenanceListFilter({
      filters,
      now,
    });
    if (filters?.ids && filters.ids.length === 0) return [];
    const idsFilter = filters?.ids
      ? inArray(maintenances.id, filters.ids)
      : undefined;
    const limit = filters?.limit;
    const offset = filters?.offset;

    // One SET LOCAL for the whole read fan-out. System associations are fetched
    // in a SINGLE set-based `inArray` query and grouped in JS, instead of the
    // former per-row N+1 loop (mirrors `getManyEntityStates`).
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        let maintenanceRows;

        if (filters?.systemId) {
          // Filter by system - need to join
          const systemMaintenanceIds = await tx
            .select({ maintenanceId: maintenanceSystems.maintenanceId })
            .from(maintenanceSystems)
            .where(eq(maintenanceSystems.systemId, filters.systemId));

          const ids = systemMaintenanceIds.map((r) => r.maintenanceId);
          if (ids.length === 0) return [];

          const where = and(
            inArray(maintenances.id, ids),
            idsFilter,
            statusFilter,
            titleFilter,
          );
          maintenanceRows =
            limit === undefined
              ? await tx.select().from(maintenances).where(where)
              : await tx
                  .select()
                  .from(maintenances)
                  .where(where)
                  .orderBy(desc(maintenances.startAt), desc(maintenances.id))
                  .limit(limit)
                  .offset(offset ?? 0);
        } else {
          const where = and(idsFilter, statusFilter, titleFilter);
          maintenanceRows =
            limit === undefined
              ? await tx.select().from(maintenances).where(where)
              : await tx
                  .select()
                  .from(maintenances)
                  .where(where)
                  .orderBy(desc(maintenances.startAt), desc(maintenances.id))
                  .limit(limit)
                  .offset(offset ?? 0);
        }

        if (maintenanceRows.length === 0) return [];

        const systemsByMaintenance = await this.getSystemsByMaintenance(
          tx,
          maintenanceRows.map((m) => m.id),
        );

        return maintenanceRows.map((m) => ({
          ...withEffectiveStatus({ row: m, now }),
          description: m.description ?? undefined,
          systemIds: systemsByMaintenance.get(m.id) ?? [],
        }));
      },
    });
  }

  /**
   * One page of the maintenances the caller may read, latest start first, with
   * an exact `total`. The caller's read scope is part of the query, so the page
   * and the count are filtered BEFORE limit/offset.
   */
  async listMaintenancePage({
    filters,
    scope,
    limit,
    offset,
  }: {
    filters?: MaintenanceListFilters;
    scope: ReadScope;
    limit: number;
    offset: number;
  }): Promise<{ items: MaintenanceWithSystems[]; total: number }> {
    const now = new Date();
    const { statusFilter, titleFilter } = buildMaintenanceListFilter({
      filters,
      now,
    });
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const where = and(
          readScopeSql({ scope, column: maintenances.id }),
          filters?.ids ? inArray(maintenances.id, filters.ids) : undefined,
          filters?.systemId
            ? inArray(
                maintenances.id,
                tx
                  .select({ id: maintenanceSystems.maintenanceId })
                  .from(maintenanceSystems)
                  .where(eq(maintenanceSystems.systemId, filters.systemId)),
              )
            : undefined,
          statusFilter,
          titleFilter,
        );
        const [{ total } = { total: 0 }] = await tx
          .select({ total: count() })
          .from(maintenances)
          .where(where);
        if (total === 0) return { items: [], total: 0 };
        const rows = await tx
          .select()
          .from(maintenances)
          .where(where)
          .orderBy(desc(maintenances.startAt), desc(maintenances.id))
          .limit(limit)
          .offset(offset);
        const systemsByMaintenance = await this.getSystemsByMaintenance(
          tx,
          rows.map((m) => m.id),
        );
        return {
          total,
          items: rows.map((m) => ({
            ...withEffectiveStatus({ row: m, now }),
            description: m.description ?? undefined,
            systemIds: systemsByMaintenance.get(m.id) ?? [],
          })),
        };
      },
    });
  }

  /**
   * Which of these maintenance ids EXIST?
   *
   * The read-permission half is the caller's read scope, so this only establishes existence - a reference to a deleted
   * maintenance must not become a link either. See
   * `findExistingIncidentIds` in incident-backend; the two are deliberately
   * identical.
   */
  async findExistingMaintenanceIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];

    const rows = await withScopedTransaction({
      db: this.db,
      run: (tx) =>
        tx
          .select({ id: maintenances.id })
          .from(maintenances)
          .where(inArray(maintenances.id, [...new Set(ids)])),
    });

    return rows.map((row) => row.id);
  }

  /**
   * Get single maintenance with full details
   */
  async getMaintenance(id: string): Promise<MaintenanceDetail | undefined> {
    // Batch the 4 sequential reads (maintenance -> systems -> updates -> links)
    // behind a single `SET LOCAL search_path`.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const [maintenance] = await tx
          .select()
          .from(maintenances)
          .where(eq(maintenances.id, id));

        if (!maintenance) return;

        const systems = await tx
          .select({ systemId: maintenanceSystems.systemId })
          .from(maintenanceSystems)
          .where(eq(maintenanceSystems.maintenanceId, id));

        const updates = await tx
          .select()
          .from(maintenanceUpdates)
          .where(eq(maintenanceUpdates.maintenanceId, id));

        const links = await tx
          .select()
          .from(maintenanceLinks)
          .where(eq(maintenanceLinks.maintenanceId, id));

        return {
          ...withEffectiveStatus({ row: maintenance, now: new Date() }),
          description: maintenance.description ?? undefined,
          systemIds: systems.map((s) => s.systemId),
          updates: updates.map((u) => ({
            ...u,
            statusChange: u.statusChange ?? undefined,
            editedAt: u.editedAt ?? undefined,
            editHistory: u.editHistory ?? [],
            createdBy: u.createdBy ?? undefined,
          })),
          links,
        };
      },
    });
  }

  /**
   * Bulk read of each maintenance's FULL update timeline (all visibilities),
   * keyed by maintenance id, in ONE set-based `inArray` query grouped in JS -
   * instead of an N+1 fan-out of {@link getMaintenance} the status-page widget
   * used purely for `.updates`. Returns the same raw update shape
   * `getMaintenance` produces; the ROUTER applies audience filtering + name
   * resolution on top, so no visibility policy lives here. Maintenances with no
   * updates are omitted.
   */
  async getBulkMaintenanceUpdates(
    maintenanceIds: string[],
  ): Promise<Record<string, MaintenanceUpdate[]>> {
    if (maintenanceIds.length === 0) return {};

    const rows = await withScopedTransaction({
      db: this.db,
      run: (tx) =>
        tx
          .select()
          .from(maintenanceUpdates)
          .where(inArray(maintenanceUpdates.maintenanceId, maintenanceIds)),
    });

    const out: Record<string, MaintenanceUpdate[]> = {};
    for (const u of rows) {
      const mapped: MaintenanceUpdate = {
        ...u,
        statusChange: u.statusChange ?? undefined,
        editedAt: u.editedAt ?? undefined,
        editHistory: u.editHistory ?? [],
        createdBy: u.createdBy ?? undefined,
      };
      const list = out[u.maintenanceId];
      if (list) list.push(mapped);
      else out[u.maintenanceId] = [mapped];
    }
    return out;
  }

  /**
   * Get active/upcoming maintenances for a system
   */
  async getMaintenancesForSystem(
    systemId: string,
  ): Promise<MaintenanceWithSystems[]> {
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        // Get maintenance IDs for this system
        const systemMaintenances = await tx
          .select({ maintenanceId: maintenanceSystems.maintenanceId })
          .from(maintenanceSystems)
          .where(eq(maintenanceSystems.systemId, systemId));

        const ids = systemMaintenances.map((r) => r.maintenanceId);
        if (ids.length === 0) return [];

        // Only scheduled or in_progress maintenances ending in the future
        // (an elapsed window reads completed, see effective-status.ts).
        const now = new Date();
        const rows = await tx
          .select()
          .from(maintenances)
          .where(
            and(
              inArray(maintenances.id, ids),
              gt(maintenances.endAt, now),
              or(
                eq(maintenances.status, "scheduled"),
                eq(maintenances.status, "in_progress"),
              ),
            ),
          );
        if (rows.length === 0) return [];

        // Fetch the full system membership for all matched maintenances in ONE
        // set-based query (was a per-row N+1 loop).
        const systemsByMaintenance = await this.getSystemsByMaintenance(
          tx,
          rows.map((m) => m.id),
        );

        return rows.map((m) => ({
          ...withEffectiveStatus({ row: m, now }),
          description: m.description ?? undefined,
          systemIds: systemsByMaintenance.get(m.id) ?? [],
        }));
      },
    });
  }

  /**
   * Batched reactive-state read for the `maintenance` entity (Model B
   * plugin-backed `read` accessor). Given maintenance ids, return the
   * reactive subset `{ status, systemIds, startAt, endAt }` for each that
   * exists (missing ids omitted). Reads the AUTHORITATIVE `maintenances` +
   * `maintenance_systems` tables — no framework `entity_state` storage. This
   * is the single source of truth `handle.mutate` snapshots `prev` from and
   * `get`/`getMany`/scope enrichment route through. `startAt`/`endAt` are
   * serialized to ISO strings to match the entity state schema.
   */
  async getManyEntityStates(
    ids: ReadonlyArray<string>,
  ): Promise<
    Record<
      string,
      {
        status: MaintenanceStatus;
        systemIds: string[];
        startAt: string;
        endAt: string;
      }
    >
  > {
    if (ids.length === 0) return {};

    // Batch the maintenances read + junction read behind a single `SET LOCAL`.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const rows = await tx
          .select({
            id: maintenances.id,
            status: maintenances.status,
            startAt: maintenances.startAt,
            endAt: maintenances.endAt,
          })
          .from(maintenances)
          .where(inArray(maintenances.id, [...ids]));
        if (rows.length === 0) return {};

        const systemsByMaintenance = await this.getSystemsByMaintenance(
          tx,
          rows.map((r) => r.id),
        );

        const out: Record<
          string,
          {
            status: MaintenanceStatus;
            systemIds: string[];
            startAt: string;
            endAt: string;
          }
        > = {};
        for (const row of rows) {
          out[row.id] = {
            status: row.status,
            systemIds: systemsByMaintenance.get(row.id) ?? [],
            startAt: row.startAt.toISOString(),
            endAt: row.endAt.toISOString(),
          };
        }
        return out;
      },
    });
  }

  /**
   * Create a new maintenance.
   *
   * `id` may be supplied by the caller so the reactive `maintenance` entity
   * can be keyed on a known id BEFORE the insert runs (the create's `prev`
   * snapshot must read the not-yet-existing row as absent — see §10.2). When
   * omitted, a fresh id is generated. The id is server-owned either way.
   */
  async createMaintenance(
    input: CreateMaintenanceInput,
    id: string = generateId(),
  ): Promise<MaintenanceWithSystems> {
    assertOrderedWindow(input);
    // Atomic: the maintenance row and its system associations must commit
    // together. Without the transaction a failure mid-loop left a committed
    // maintenance with only some (or none) of its system links.
    await this.db.transaction(async (tx) => {
      await tx.insert(maintenances).values({
        id,
        title: input.title,
        description: input.description,
        suppressNotifications: input.suppressNotifications ?? false,
        status: "scheduled",
        startAt: input.startAt,
        endAt: input.endAt,
      });

      // Insert system associations
      for (const systemId of input.systemIds) {
        await tx.insert(maintenanceSystems).values({
          maintenanceId: id,
          systemId,
        });
      }

      await this.announceLifecycle({ tx, event: "created", ids: [id] });
    });

    return (await this.getMaintenance(id))!;
  }

  /**
   * Update an existing maintenance.
   *
   * New times can put a running or completed window back to `scheduled` (see
   * {@link isPutBackToScheduled}). That is recorded on the timeline, like every
   * other status change, and the status-transition job starts the window again
   * at its new start.
   */
  async updateMaintenance(
    input: UpdateMaintenanceInput,
    userId?: string,
  ): Promise<MaintenanceWithSystems | undefined> {
    const [existing] = await this.db
      .select()
      .from(maintenances)
      .where(eq(maintenances.id, input.id));

    if (!existing) return undefined;

    // Build update object
    const updateData: Partial<typeof maintenances.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.title !== undefined) updateData.title = input.title;
    if (input.description !== undefined)
      updateData.description = input.description;
    if (input.suppressNotifications !== undefined)
      updateData.suppressNotifications = input.suppressNotifications;
    if (input.startAt !== undefined) updateData.startAt = input.startAt;
    if (input.endAt !== undefined) updateData.endAt = input.endAt;

    // Only fields the caller actually sent changed; an empty edit announces
    // nothing.
    const changedFields = [
      "title",
      "description",
      "suppressNotifications",
      "startAt",
      "endAt",
      "systemIds",
    ].filter(
      (field) => input[field as keyof UpdateMaintenanceInput] !== undefined,
    );

    // Atomic: the field update and the delete-then-reinsert of system links must
    // commit together. Without the transaction a failure after the delete left
    // the maintenance with ALL system associations wiped. The lifecycle event
    // is recorded in the same transaction.
    await this.db.transaction(async (tx) => {
      // The window as it will be, judged on the row as it is now: a new start
      // or end alone must still fit the stored other one.
      if (input.startAt !== undefined || input.endAt !== undefined) {
        const [locked] = await tx
          .select({
            startAt: maintenances.startAt,
            endAt: maintenances.endAt,
          })
          .from(maintenances)
          .where(eq(maintenances.id, input.id))
          .for("update");
        if (locked) {
          assertOrderedWindow({
            startAt: input.startAt ?? locked.startAt,
            endAt: input.endAt ?? locked.endAt,
          });
        }
      }

      // Before the new times and systems are written: the window that stops
      // here is the one that was running.
      const flip = await this.putBackToScheduled({ tx, input, userId });

      await tx
        .update(maintenances)
        .set(updateData)
        .where(eq(maintenances.id, input.id));

      // Update system associations if provided
      if (input.systemIds !== undefined) {
        await tx
          .delete(maintenanceSystems)
          .where(eq(maintenanceSystems.maintenanceId, input.id));

        for (const systemId of input.systemIds) {
          await tx.insert(maintenanceSystems).values({
            maintenanceId: input.id,
            systemId,
          });
        }
      }

      if (changedFields.length > 0) {
        await this.announceLifecycle({
          tx,
          event: "updated",
          ids: [input.id],
          changedFields: statusFlipFields({
            flip,
            base: flip ? [...changedFields, "updates"] : changedFields,
          }),
        });
      }
      await this.announceWindowFlip({ tx, flip });
    });

    return (await this.getMaintenance(input.id))!;
  }

  /**
   * Put a window back to `scheduled` when the times in `input` ask for it, with
   * the timeline entry that says so. The row is locked first, so the job that
   * starts and completes windows cannot change the status in between.
   */
  private async putBackToScheduled({
    tx,
    input,
    userId,
  }: {
    tx: MaintenanceTx;
    input: UpdateMaintenanceInput;
    userId: string | undefined;
  }): Promise<StatusFlip | undefined> {
    if (input.startAt === undefined && input.endAt === undefined) return;
    const [locked] = await tx
      .select({
        status: maintenances.status,
        startAt: maintenances.startAt,
        endAt: maintenances.endAt,
      })
      .from(maintenances)
      .where(eq(maintenances.id, input.id))
      .for("update");
    if (
      !locked ||
      !isPutBackToScheduled({
        status: locked.status,
        previous: locked,
        next: {
          startAt: input.startAt ?? locked.startAt,
          endAt: input.endAt ?? locked.endAt,
        },
        now: new Date(),
      })
    ) {
      return;
    }
    const flip = await this.flipStatus({
      tx,
      maintenanceId: input.id,
      to: "scheduled",
    });
    const rescheduledAt = new Date();
    await tx
      .update(maintenances)
      .set({ rescheduledAt })
      .where(eq(maintenances.id, input.id));
    await tx.insert(maintenanceUpdates).values({
      id: generateId(),
      maintenanceId: input.id,
      createdAt: rescheduledAt,
      message: "Maintenance rescheduled",
      statusChange: "scheduled",
      createdBy: userId,
    });
    return flip;
  }

  /**
   * The writes of a new timeline entry, inside `tx`: the status flip and the
   * entry that records it must commit together (status/timeline divergence
   * otherwise).
   */
  private async writeUpdate({
    tx,
    input,
    userId,
  }: {
    tx: MaintenanceTx;
    input: AddMaintenanceUpdateInput;
    userId?: string;
  }) {
    const flip = input.statusChange
      ? await this.flipStatus({
          tx,
          maintenanceId: input.maintenanceId,
          to: input.statusChange,
        })
      : undefined;

    const [inserted] = await tx
      .insert(maintenanceUpdates)
      .values({
        id: generateId(),
        maintenanceId: input.maintenanceId,
        message: input.message,
        statusChange: input.statusChange,
        visibility: input.visibility ?? "public",
        createdBy: userId,
        // Never in the future.
        ...(input.occurredAt && input.occurredAt.getTime() < Date.now()
          ? { createdAt: input.occurredAt }
          : {}),
      })
      .returning();
    await this.announceLifecycle({
      tx,
      event: "updated",
      ids: [input.maintenanceId],
      changedFields: statusFlipFields({ flip, base: ["updates"] }),
    });
    await this.announceWindowFlip({ tx, flip, occurredAt: input.occurredAt });
    return inserted;
  }

  /**
   * Post the automatic start or end of a window the job found due. Returns
   * false, and writes nothing, when the window changed since the job read it: a
   * person may have moved, started or closed it in between. The check runs
   * under the row lock, so nobody can do that between the check and the flip.
   */
  async addAutomaticUpdate({
    due,
    input,
  }: {
    due: Pick<
      DueMaintenance,
      "id" | "startAt" | "endAt" | "rescheduledAt" | "storedStatus"
    >;
    input: AddMaintenanceUpdateInput;
  }): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({
          status: maintenances.status,
          startAt: maintenances.startAt,
          endAt: maintenances.endAt,
          rescheduledAt: maintenances.rescheduledAt,
        })
        .from(maintenances)
        .where(eq(maintenances.id, due.id))
        .for("update");
      const unchanged =
        locked?.status === due.storedStatus &&
        locked.startAt.getTime() === due.startAt.getTime() &&
        locked.endAt.getTime() === due.endAt.getTime() &&
        locked.rescheduledAt?.getTime() === due.rescheduledAt?.getTime();
      if (!unchanged) return false;
      await this.writeUpdate({ tx, input });
      return true;
    });
  }

  /**
   * Add a status update to a maintenance
   */
  async addUpdate(
    input: AddMaintenanceUpdateInput,
    userId?: string,
  ): Promise<MaintenanceUpdate> {
    const update = await this.db.transaction((tx) =>
      this.writeUpdate({ tx, input, userId }),
    );

    return {
      ...update,
      statusChange: update.statusChange ?? undefined,
      editedAt: update.editedAt ?? undefined,
      editHistory: update.editHistory ?? [],
      createdBy: update.createdBy ?? undefined,
    };
  }

  /**
   * Edit a published update in place. Scoped by `maintenanceId` (mirrors
   * `removeLink`). Only the provided fields change. When any field actually
   * changes, the CURRENT values are archived into `editHistory` (oldest first)
   * and `editedAt` is stamped, so the timeline can show a GitHub-style history
   * of edits. A no-op edit (nothing changed) neither archives a snapshot nor
   * marks the update "edited".
   *
   * When the edit changes or removes (`null`) `statusChange` OR re-times the
   * update (`createdAt`),
   * the maintenance's own `status` is re-derived from the most recent
   * status-bearing update (see {@link deriveStatusFromTimeline}) so the header
   * and timeline never diverge - including the edge case where the latest row is
   * message-only and the header must follow an earlier status-bearing update,
   * and the case where re-timing changes which update is latest.
   */
  async editUpdate(
    input: EditMaintenanceUpdateInput,
  ): Promise<MaintenanceUpdate | undefined> {
    const update = await this.db.transaction(async (tx) => {
      // Read under the window's lock: a concurrent edit is then either fully
      // before this one (and part of the history archived here) or after it.
      await tx
        .select({ id: maintenances.id })
        .from(maintenances)
        .where(eq(maintenances.id, input.maintenanceId))
        .for("update");
      const [existing] = await tx
      .select()
      .from(maintenanceUpdates)
      .where(
        and(
          eq(maintenanceUpdates.id, input.id),
          eq(maintenanceUpdates.maintenanceId, input.maintenanceId),
        ),
      );
    if (!existing) return undefined;

    // Only fields that actually differ count as a change; the edit form always
    // re-sends message/status/visibility, so a bare save must not manufacture a
    // spurious "edited" marker or history entry.
    const messageChanged =
      input.message !== undefined && input.message !== existing.message;
    const statusChanged =
      input.statusChange !== undefined &&
      (input.statusChange ?? null) !== (existing.statusChange ?? null);
    const visibilityChanged =
      input.visibility !== undefined && input.visibility !== existing.visibility;
    const createdAtChanged =
      input.createdAt !== undefined &&
      input.createdAt.getTime() !== existing.createdAt.getTime();
    const contentChanged =
      messageChanged || statusChanged || visibilityChanged || createdAtChanged;

    const now = new Date();
    const updateData: Partial<typeof maintenanceUpdates.$inferInsert> = {};
    if (input.message !== undefined) updateData.message = input.message;
    if (input.statusChange !== undefined)
      updateData.statusChange = input.statusChange;
    if (input.visibility !== undefined)
      updateData.visibility = input.visibility;
    if (input.createdAt !== undefined) updateData.createdAt = input.createdAt;

    if (contentChanged) {
      updateData.editedAt = now;
      // Archive the pre-edit version (oldest first). Timestamps are ISO strings
      // so the jsonb payload round-trips through JSON cleanly.
      const snapshot: MaintenanceUpdateEditSnapshot = {
        message: existing.message,
        statusChange: existing.statusChange ?? undefined,
        visibility: existing.visibility,
        createdAt: existing.createdAt.toISOString(),
        editedAt: now.toISOString(),
      };
      updateData.editHistory = [...(existing.editHistory ?? []), snapshot];
    }

    // Nothing provided to change: return the current row untouched (a bare
    // `.set({})` would throw), leaving `editedAt`/`editHistory` as they were.
    if (Object.keys(updateData).length === 0) return existing;

      let flip: StatusFlip | undefined;
      const [updated] = await tx
        .update(maintenanceUpdates)
        .set(updateData)
        .where(
          and(
            eq(maintenanceUpdates.id, input.id),
            eq(maintenanceUpdates.maintenanceId, input.maintenanceId),
          ),
        )
        .returning();

      // Re-derive the header from the most recent status-bearing update
      // whenever the edit changed a status OR re-timed the update. This handles
      // editing a non-latest update (header keeps the newest status), the
      // message-only latest edge case (header follows the prior status-bearing
      // update), AND a re-time that changes which update is latest.
      if (statusChanged || createdAtChanged) {
        // Removing the only status change leaves the status a new window has.
        const derived =
          (await deriveStatusFromTimeline(tx, input.maintenanceId)) ??
          (statusChanged && input.statusChange === null
            ? "scheduled"
            : undefined);
        if (derived) {
          flip = await this.flipStatus({
            tx,
            maintenanceId: input.maintenanceId,
            to: derived,
          });
        }
      }
      await this.announceLifecycle({
        tx,
        event: "updated",
        ids: [input.maintenanceId],
        changedFields: statusFlipFields({ flip, base: ["updates"] }),
      });
      await this.announceWindowFlip({ tx, flip });
      return updated;
    });
    if (!update) return undefined;

    return {
      ...update,
      statusChange: update.statusChange ?? undefined,
      editedAt: update.editedAt ?? undefined,
      editHistory: update.editHistory ?? [],
      createdBy: update.createdBy ?? undefined,
    };
  }

  /**
   * Delete a published update. Scoped by `maintenanceId` (mirrors `removeLink`).
   * Returns the parent maintenanceId so the caller can invalidate caches, or
   * undefined if the update did not exist under that maintenance.
   *
   * When the deleted update CARRIED a status, the maintenance's `status` is
   * re-derived from the remaining timeline in the SAME transaction (see
   * {@link deriveStatusFromTimeline}) so deleting the latest status-bearing
   * update never leaves the header pinned to a now-gone status. A message-only
   * delete can never change the derived status, so it skips the re-derivation.
   * If no status-bearing update remains, the status is left intact (deletion is
   * irreversible; we never null a status the header still needs).
   */
  async deleteUpdate(
    id: string,
    maintenanceId: string,
  ): Promise<string | undefined> {
    const result = await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(maintenanceUpdates)
        .where(
          and(
            eq(maintenanceUpdates.id, id),
            eq(maintenanceUpdates.maintenanceId, maintenanceId),
          ),
        );
      if (!existing) return;

      await tx
        .delete(maintenanceUpdates)
        .where(
          and(
            eq(maintenanceUpdates.id, id),
            eq(maintenanceUpdates.maintenanceId, maintenanceId),
          ),
        );

      let flip: StatusFlip | undefined;
      if (existing.statusChange !== null) {
        const derived = await deriveStatusFromTimeline(tx, maintenanceId);
        if (derived) {
          flip = await this.flipStatus({ tx, maintenanceId, to: derived });
        }
      }

      await this.announceLifecycle({
        tx,
        event: "updated",
        ids: [existing.maintenanceId],
        changedFields: statusFlipFields({ flip, base: ["updates"] }),
      });
      await this.announceWindowFlip({ tx, flip });
      return { maintenanceId: existing.maintenanceId };
    });
    if (!result) return undefined;
    return result.maintenanceId;
  }

  /**
   * Close a maintenance early. A window that is already completed or was
   * canceled is left alone (`outcome` says which), judged on the locked row, so
   * a repeated or concurrent close writes nothing.
   */
  async closeMaintenance(
    id: string,
    message?: string,
    userId?: string,
  ): Promise<
    | { maintenance: MaintenanceWithSystems; outcome: CloseOutcome }
    | undefined
  > {
    // Atomic: mark completed + write the closing timeline entry together.
    const outcome = await this.db.transaction(
      async (tx): Promise<CloseOutcome | undefined> => {
        const [locked] = await tx
          .select({ status: maintenances.status })
          .from(maintenances)
          .where(eq(maintenances.id, id))
          .for("update");
        if (!locked) return;
        if (locked.status === "completed") return "alreadyCompleted";
        if (locked.status === "cancelled") return "cancelled";

        const flip = await this.flipStatus({
          tx,
          maintenanceId: id,
          to: "completed",
        });

        // Add update entry
        await tx.insert(maintenanceUpdates).values({
          id: generateId(),
          maintenanceId: id,
          message: message ?? "Maintenance completed early",
          statusChange: "completed",
          createdBy: userId,
        });
        await this.announceLifecycle({
          tx,
          event: "updated",
          ids: [id],
          changedFields: statusFlipFields({ flip, base: ["updates"] }),
        });
        await this.announceWindowFlip({ tx, flip });
        return "closed";
      },
    );
    if (!outcome) return undefined;

    const maintenance = await this.getMaintenance(id);
    return maintenance ? { maintenance, outcome } : undefined;
  }

  /**
   * Delete a maintenance
   */
  async deleteMaintenance(id: string): Promise<boolean> {
    const [existing] = await this.db
      .select()
      .from(maintenances)
      .where(eq(maintenances.id, id));

    if (!existing) return false;

    // Cascade delete handles junctions and updates
    await this.db.transaction(async (tx) => {
      await tx.delete(maintenances).where(eq(maintenances.id, id));
      await this.announceLifecycle({ tx, event: "deleted", ids: [id] });
    });
    return true;
  }

  /**
   * Add a link to a maintenance.
   */
  async addLink(input: AddMaintenanceLinkInput): Promise<MaintenanceLink> {
    const id = generateId();
    // `.returning()` yields the inserted row directly, removing the former
    // standalone re-select (one query instead of two).
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(maintenanceLinks)
        .values({
          id,
          maintenanceId: input.maintenanceId,
          label: input.label,
          url: input.url,
          visibility: input.visibility ?? "public",
        })
        .returning();
      await this.announceLifecycle({
        tx,
        event: "updated",
        ids: [input.maintenanceId],
        changedFields: ["links"],
      });
      return row;
    });
  }

  /**
   * Edit a link in place. Scoped by `maintenanceId` (anti-spoof, mirrors
   * `removeLink`): a link belonging to a different maintenance cannot be edited
   * by pairing its id with a maintenance the caller manages. Only the provided
   * fields change; returns the updated row, or undefined if the pair did not
   * match.
   */
  async updateLink(
    input: UpdateMaintenanceLinkInput,
  ): Promise<MaintenanceLink | undefined> {
    const [existing] = await this.db
      .select()
      .from(maintenanceLinks)
      .where(
        and(
          eq(maintenanceLinks.id, input.id),
          eq(maintenanceLinks.maintenanceId, input.maintenanceId),
        ),
      );
    if (!existing) return undefined;

    const updateData: Partial<typeof maintenanceLinks.$inferInsert> = {};
    if (input.label !== undefined) updateData.label = input.label;
    if (input.url !== undefined) updateData.url = input.url;
    if (input.visibility !== undefined)
      updateData.visibility = input.visibility;
    if (Object.keys(updateData).length === 0) return existing;

    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(maintenanceLinks)
        .set(updateData)
        .where(
          and(
            eq(maintenanceLinks.id, input.id),
            eq(maintenanceLinks.maintenanceId, input.maintenanceId),
          ),
        )
        .returning();
      await this.announceLifecycle({
        tx,
        event: "updated",
        ids: [input.maintenanceId],
        changedFields: ["links"],
      });
      return row;
    });
  }

  /**
   * Remove a link. Returns the parent maintenanceId so the caller can
   * invalidate the right cache entry, or undefined if the link did not
   * exist.
   */
  async removeLink(
    id: string,
    maintenanceId: string,
  ): Promise<string | undefined> {
    // Scope by maintenanceId: the caller is authorized (idParam) against THIS
    // maintenance, so a link belonging to a different maintenance must not be
    // removable by pairing its link id with a maintenance the caller manages.
    const [existing] = await this.db
      .select()
      .from(maintenanceLinks)
      .where(
        and(
          eq(maintenanceLinks.id, id),
          eq(maintenanceLinks.maintenanceId, maintenanceId),
        ),
      );
    if (!existing) return undefined;
    await this.db.transaction(async (tx) => {
      await tx
        .delete(maintenanceLinks)
        .where(
          and(
            eq(maintenanceLinks.id, id),
            eq(maintenanceLinks.maintenanceId, maintenanceId),
          ),
        );
      await this.announceLifecycle({
        tx,
        event: "updated",
        ids: [existing.maintenanceId],
        changedFields: ["links"],
      });
    });
    return existing.maintenanceId;
  }

  /**
   * Check if a system has an active maintenance with notification suppression enabled.
   * A maintenance is considered "active" if its status is "in_progress".
   */
  async hasActiveMaintenanceWithSuppression(
    systemId: string,
  ): Promise<boolean> {
    return (await this.findSuppressingMaintenance(systemId)) !== null;
  }

  /**
   * Drop a deleted catalog system from every maintenance window that targeted
   * it (the junction has no foreign key into the catalog plugin's schema, so
   * nothing cascades on its own). Mirrors incident-backend: the window itself
   * stays, with one system fewer. Returns the ids of the windows that
   * referenced the system so the caller can invalidate/announce them.
   */
  async removeSystemAssociations(systemId: string): Promise<string[]> {
    return this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(maintenanceSystems)
        .where(eq(maintenanceSystems.systemId, systemId))
        .returning({ maintenanceId: maintenanceSystems.maintenanceId });
      const maintenanceIds = removed.map((row) => row.maintenanceId);
      await this.announceLifecycle({
        tx,
        event: "updated",
        ids: maintenanceIds,
        changedFields: ["systemIds"],
      });
      return maintenanceIds;
    });
  }

  /**
   * The in-progress maintenance with notification suppression that covers
   * `systemId` (oldest first), or null. This is the maintenance mute source of
   * the problems platform: problems that open during the window are silent for
   * their whole life. Reads the shared tables, so every pod agrees.
   */
  async findSuppressingMaintenance(
    systemId: string,
  ): Promise<{ id: string; title: string } | null> {
    // Get maintenance IDs for this system
    const systemMaintenances = await this.db
      .select({ maintenanceId: maintenanceSystems.maintenanceId })
      .from(maintenanceSystems)
      .where(eq(maintenanceSystems.systemId, systemId));

    const ids = systemMaintenances.map((r) => r.maintenanceId);
    if (ids.length === 0) return null;

    // In-progress maintenances of this system with suppressNotifications enabled
    const [match] = await this.db
      .select({ id: maintenances.id, title: maintenances.title })
      .from(maintenances)
      .where(
        and(
          inArray(maintenances.id, ids),
          effectiveStatusPredicate({ status: "in_progress", now: new Date() }),
          eq(maintenances.suppressNotifications, true),
        ),
      )
      .orderBy(asc(maintenances.startAt), asc(maintenances.id))
      .limit(1);

    return match ?? null;
  }

  /**
   * Check if a system currently has an active maintenance window,
   * regardless of whether notification suppression is enabled. A
   * maintenance is "active" when its status is "in_progress".
   *
   * Unlike {@link hasActiveMaintenanceWithSuppression}, this is
   * suppression-agnostic: it answers "is this system in a maintenance
   * window right now?" so automations can gate on maintenance state
   * without being coupled to the notification-suppression flag.
   */
  async hasActiveMaintenance(systemId: string): Promise<boolean> {
    const systemMaintenances = await this.db
      .select({ maintenanceId: maintenanceSystems.maintenanceId })
      .from(maintenanceSystems)
      .where(eq(maintenanceSystems.systemId, systemId));

    const ids = systemMaintenances.map((r) => r.maintenanceId);
    if (ids.length === 0) return false;

    const [match] = await this.db
      .select({ id: maintenances.id })
      .from(maintenances)
      .where(
        and(
          inArray(maintenances.id, ids),
          effectiveStatusPredicate({ status: "in_progress", now: new Date() }),
        ),
      )
      .limit(1);

    return !!match;
  }

  /**
   * Global read of all currently-active (in_progress) maintenance windows,
   * grouped by the systems they affect. Returns one entry per system that has
   * at least one in_progress window; systems with none are absent (so the
   * result is safe to feed straight into the system-signals deriver). Reads the
   * shared, durable `maintenances` + `maintenance_systems` tables so the answer
   * is identical on every pod.
   *
   * Unlike {@link getMaintenancesForSystem} (per system, scheduled +
   * in_progress) and the bulk-by-systemIds RPC, this is GLOBAL across all
   * systems and limited to in_progress - it backs the `system.issues`
   * aggregator contributor, which reports problems for ALL systems at once.
   */
  async getActiveMaintenancesBySystem(): Promise<
    Record<string, MaintenanceWithSystems[]>
  > {
    // Batch the active-windows read + junction read behind one `SET LOCAL`.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const now = new Date();
        const activeRows = await tx
          .select()
          .from(maintenances)
          .where(effectiveStatusPredicate({ status: "in_progress", now }));
        if (activeRows.length === 0) return {};

        const systemsByMaintenance = await this.getSystemsByMaintenance(
          tx,
          activeRows.map((m) => m.id),
        );

        const result: Record<string, MaintenanceWithSystems[]> = {};
        for (const m of activeRows) {
          const systemIds = systemsByMaintenance.get(m.id) ?? [];
          const withSystems: MaintenanceWithSystems = {
            ...withEffectiveStatus({ row: m, now }),
            description: m.description ?? undefined,
            systemIds,
          };
          for (const systemId of systemIds) {
            (result[systemId] ??= []).push(withSystems);
          }
        }

        return result;
      },
    });
  }

  /**
   * Read maintenance windows that OVERLAP `[from, to]` for the given systems,
   * INCLUDING already-completed windows and EXCLUDING only `cancelled` ones.
   *
   * Backs the SLO error-budget maintenance exclusion, whose budget window is
   * TRAILING (e.g. the last 30 days): a planned maintenance that has since
   * transitioned to `completed` must still be subtracted, so the active-only
   * filter used by {@link getMaintenancesForSystem} is wrong here. Because
   * every non-cancelled status is returned by pure time overlap, the subtracted
   * amount is stable (monotonic) as a window moves `scheduled -> in_progress ->
   * completed`. Overlap test: `startAt <= to AND endAt >= from`.
   *
   * `endAt` of a window that was closed early is the moment it was closed (see
   * {@link actualEndOf}), not the planned end: what happens after the work is
   * done is not maintenance. A window closed before it started covers nothing
   * and is left out. Reads the shared, durable tables so the answer is identical on every pod. Returns one
   * entry per requested system that has at least one overlapping window.
   */
  async getMaintenanceWindowsForRange({
    systemIds,
    from,
    to,
  }: {
    systemIds: string[];
    from: Date;
    to: Date;
  }): Promise<Record<string, MaintenanceWithSystems[]>> {
    if (systemIds.length === 0) return {};

    // Batch the 3 sequential reads (requested membership -> overlapping windows
    // -> full membership) behind a single `SET LOCAL search_path`.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        // Maintenance ids attached to any of the requested systems.
        const requestedSystemRows = await tx
          .select({ maintenanceId: maintenanceSystems.maintenanceId })
          .from(maintenanceSystems)
          .where(inArray(maintenanceSystems.systemId, systemIds));
        if (requestedSystemRows.length === 0) return {};

        const candidateIds = [
          ...new Set(requestedSystemRows.map((r) => r.maintenanceId)),
        ];

        // Non-cancelled windows whose [startAt, endAt] overlaps [from, to].
        const rows = await tx
          .select()
          .from(maintenances)
          .where(
            and(
              inArray(maintenances.id, candidateIds),
              ne(maintenances.status, "cancelled"),
              lte(maintenances.startAt, to),
              gte(maintenances.endAt, from),
            ),
          );
        if (rows.length === 0) return {};

        // Full system membership for the overlapping windows (accurate systemIds).
        const systemsByMaintenance = await this.getSystemsByMaintenance(
          tx,
          rows.map((m) => m.id),
        );

        const completedIds = rows
          .filter((m) => m.status === "completed")
          .map((m) => m.id);
        const statusEntries = new Map<
          string,
          { statusChange: MaintenanceStatus; createdAt: Date }[]
        >();
        if (completedIds.length > 0) {
          const entries = await tx
            .select({
              maintenanceId: maintenanceUpdates.maintenanceId,
              statusChange: maintenanceUpdates.statusChange,
              createdAt: maintenanceUpdates.createdAt,
            })
            .from(maintenanceUpdates)
            .where(
              and(
                inArray(maintenanceUpdates.maintenanceId, completedIds),
                isNotNull(maintenanceUpdates.statusChange),
              ),
            )
            .orderBy(asc(maintenanceUpdates.createdAt), asc(maintenanceUpdates.id));
          for (const { maintenanceId, statusChange, createdAt } of entries) {
            if (!statusChange) continue;
            const list = statusEntries.get(maintenanceId) ?? [];
            list.push({ statusChange, createdAt });
            statusEntries.set(maintenanceId, list);
          }
        }

        const requested = new Set(systemIds);
        const result: Record<string, MaintenanceWithSystems[]> = {};
        for (const m of rows) {
          const endAt = actualEndOf({
            endAt: m.endAt,
            statusEntries: statusEntries.get(m.id) ?? [],
          });
          const closedEarly = endAt < m.endAt;
          if (closedEarly && (endAt <= m.startAt || endAt < from)) continue;
          const affectedSystems = systemsByMaintenance.get(m.id) ?? [];
          const withSystems: MaintenanceWithSystems = {
            ...withEffectiveStatus({ row: m, now: new Date() }),
            endAt,
            description: m.description ?? undefined,
            systemIds: affectedSystems,
          };
          // Group only under the systems the caller asked about.
          for (const systemId of affectedSystems) {
            if (!requested.has(systemId)) continue;
            (result[systemId] ??= []).push(withSystems);
          }
        }

        return result;
      },
    });
  }

  /**
   * Windows a job run is about to move on, each with its systems and the time
   * the transition is recorded with (see {@link automaticTransitionTime}).
   */
  private async toDueMaintenances({
    tx,
    rows,
    plannedAt,
  }: {
    tx: ScopedQueryRunner<typeof schema>;
    rows: (typeof maintenances.$inferSelect)[];
    plannedAt: "startAt" | "endAt";
  }): Promise<DueMaintenance[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((m) => m.id);
    const systemsByMaintenance = await this.getSystemsByMaintenance(tx, ids);
    const latestEntries = await tx
      .selectDistinctOn([maintenanceUpdates.maintenanceId], {
        maintenanceId: maintenanceUpdates.maintenanceId,
        createdAt: maintenanceUpdates.createdAt,
      })
      .from(maintenanceUpdates)
      .where(
        and(
          inArray(maintenanceUpdates.maintenanceId, ids),
          isNotNull(maintenanceUpdates.statusChange),
        ),
      )
      .orderBy(
        asc(maintenanceUpdates.maintenanceId),
        desc(maintenanceUpdates.createdAt),
      );
    const latestAt = new Map(
      latestEntries.map((entry) => [entry.maintenanceId, entry.createdAt]),
    );
    return rows.map((m) => ({
      ...m,
      storedStatus: m.status,
      description: m.description ?? undefined,
      systemIds: systemsByMaintenance.get(m.id) ?? [],
      transitionAt: automaticTransitionTime({
        plannedAt: m[plannedAt],
        rescheduledAt: m.rescheduledAt,
        latestStatusEntryAt: latestAt.get(m.id),
      }),
    }));
  }

  /**
   * Get maintenances that should transition from 'scheduled' to 'in_progress'.
   * These are maintenances where status = 'scheduled' AND startAt <= now.
   */
  async getMaintenancesToStart(): Promise<DueMaintenance[]> {
    const now = new Date();

    // One SET LOCAL for the read fan-out. System associations are fetched in a
    // SINGLE set-based `inArray` query and grouped in JS via
    // `getSystemsByMaintenance`, instead of the former per-row N+1 loop.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const rows = await tx
          .select()
          .from(maintenances)
          .where(eq(maintenances.status, "scheduled"));

        // Filter in JS since Drizzle SQL comparison can be tricky with dates
        const startable = rows.filter((m) => m.startAt <= now);
        return this.toDueMaintenances({ tx, rows: startable, plannedAt: "startAt" });
      },
    });
  }

  /**
   * Get maintenances that should transition from 'in_progress' to 'completed'.
   * These are maintenances where status = 'in_progress' AND endAt <= now.
   */
  async getMaintenancesToComplete(): Promise<DueMaintenance[]> {
    const now = new Date();

    // One SET LOCAL for the read fan-out. System associations are fetched in a
    // SINGLE set-based `inArray` query and grouped in JS via
    // `getSystemsByMaintenance`, instead of the former per-row N+1 loop.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const rows = await tx
          .select()
          .from(maintenances)
          .where(eq(maintenances.status, "in_progress"));

        // Filter in JS for those that have ended
        const completable = rows.filter((m) => m.endAt <= now);
        return this.toDueMaintenances({ tx, rows: completable, plannedAt: "endAt" });
      },
    });
  }
}
