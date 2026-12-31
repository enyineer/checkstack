import {
  emitResourceLifecycle,
  type EmitHookFn,
  type EventBus,
  type OutboxExecutor,
} from "@checkstack/backend-api";
import {
  incidentHooks,
  incidentResourceTypes,
  type IncidentSeverity,
  type IncidentStatus,
} from "@checkstack/incident-common";

/**
 * The incident facts every lifecycle emission carries: ids and key facts only
 * (the payload of the public `incident.incident.*` hooks), never the record.
 */
export interface IncidentFacts {
  id: string;
  systemIds: string[];
  status: IncidentStatus;
  severity: IncidentSeverity;
}

/**
 * The fields {@link incidentChangedFields} compares between two snapshots; also
 * what a write's transaction reads back (`IncidentSnapshot`) so the lifecycle
 * event is built from the state the write left, inside the same transaction.
 */
export interface ComparableIncident extends IncidentFacts {
  title?: string;
  description?: string | null;
  suppressNotifications?: boolean;
  healthOverride?: string | null;
}

const COMPARED_SCALARS = [
  "title",
  "description",
  "severity",
  "status",
  "suppressNotifications",
  "healthOverride",
] as const;

/**
 * Wrap an event bus as the `emitHook` function the lifecycle helpers take.
 * `undefined` (tests without a bus) stays `undefined`: nothing is emitted.
 */
export function emitHookOf({
  eventBus,
}: {
  eventBus: EventBus | undefined;
}): EmitHookFn | undefined {
  if (!eventBus) return undefined;
  return (args) => eventBus.emit(args);
}

/**
 * Which top-level incident fields differ between two snapshots, plus any
 * `extra` field the caller knows changed but a snapshot cannot show (the
 * timeline `updates`, the `links`). An empty result means the write
 * changed nothing observable and must emit nothing.
 */
export function incidentChangedFields({
  before,
  after,
  extra = [],
}: {
  before: ComparableIncident;
  after: ComparableIncident;
  extra?: readonly string[];
}): string[] {
  const changed: string[] = [];
  for (const field of COMPARED_SCALARS) {
    if ((before[field] ?? null) !== (after[field] ?? null)) changed.push(field);
  }
  const previous = new Set(before.systemIds);
  const next = new Set(after.systemIds);
  if (
    previous.size !== next.size ||
    [...previous].some((systemId) => !next.has(systemId))
  ) {
    changed.push("systemIds");
  }
  for (const field of extra) {
    if (!changed.includes(field)) changed.push(field);
  }
  return changed;
}

/** What happened to an incident, as every write path reports it. */
export type IncidentChange =
  | { event: "created"; incident: IncidentFacts }
  | { event: "deleted"; incident: IncidentFacts }
  | {
      event: "updated";
      incident: IncidentFacts;
      /** Fields that changed; empty = nothing changed, nothing is emitted. */
      changedFields: readonly string[];
      /** Systems the change took off the incident. */
      removedSystemIds?: readonly string[];
    };

/** The systems of `before` that `after` no longer affects. */
export function removedSystemIdsOf({
  before,
  after,
}: {
  before: Pick<IncidentFacts, "systemIds"> | undefined;
  after: Pick<IncidentFacts, "systemIds">;
}): string[] {
  return (before?.systemIds ?? []).filter((id) => !after.systemIds.includes(id));
}

/**
 * THE single place incident lifecycle is announced, so the RPC router, the bulk
 * paths, the automation actions, the problem-timeline path and the system
 * cleanup share identical semantics and can never drift. Call it as the LAST
 * statement of the write's OWN transaction and pass that transaction as `tx`:
 * every hook below is an OUTBOX hook, so the event row is recorded through
 * `tx` and commits or rolls back WITH the write (a crash can never lose it or
 * announce a write that rolled back). Realtime signals, cache invalidation and
 * notifications are NOT outbox work: they stay after the commit.
 *
 * It emits the generic `core.resource.*` hook and the public domain hook:
 *
 * - `created`: `core.resource.created` + `incident.incident.created`
 * - `updated`: `core.resource.updated` (with `changedFields`) +
 *   `incident.incident.updated`, or `incident.incident.resolved` when the
 *   change moved the status to resolved (a reopen is an update)
 * - `deleted`: `core.resource.deleted` + `incident.incident.deleted`
 *
 * A no-op when no `emitHook` is wired (tests) or an `updated` carries no
 * changed field.
 */
export async function emitIncidentLifecycle({
  emitHook,
  change,
  tx,
}: {
  emitHook: EmitHookFn | undefined;
  change: IncidentChange;
  /** The transaction doing the write; the events are recorded through it. */
  tx: OutboxExecutor;
}): Promise<void> {
  if (!emitHook) return;
  const { incident } = change;
  const facts = {
    incidentId: incident.id,
    systemIds: incident.systemIds,
    status: incident.status,
    severity: incident.severity,
  };
  switch (change.event) {
    case "created": {
      await emitResourceLifecycle({
        emitHook,
        event: "created",
        resourceType: incidentResourceTypes.incident,
        ids: [incident.id],
        tx,
      });
      await emitHook({ hook: incidentHooks.created, payload: facts, tx });
      return;
    }
    case "updated": {
      if (change.changedFields.length === 0) return;
      await emitResourceLifecycle({
        emitHook,
        event: "updated",
        resourceType: incidentResourceTypes.incident,
        ids: [incident.id],
        changedFields: change.changedFields,
        tx,
      });
      const resolved =
        incident.status === "resolved" && change.changedFields.includes("status");
      await (resolved
        ? emitHook({ hook: incidentHooks.resolved, payload: facts, tx })
        : emitHook({
            hook: incidentHooks.updated,
            payload: {
              ...facts,
              changedFields: [...change.changedFields],
              ...(change.removedSystemIds?.length
                ? { removedSystemIds: [...change.removedSystemIds] }
                : {}),
            },
            tx,
          }));
      return;
    }
    case "deleted": {
      await emitResourceLifecycle({
        emitHook,
        event: "deleted",
        resourceType: incidentResourceTypes.incident,
        ids: [incident.id],
        tx,
      });
      await emitHook({ hook: incidentHooks.deleted, payload: facts, tx });
      return;
    }
  }
}

/**
 * The hook an incident write runs as the LAST statement of its own
 * transaction: `incident` is the state the write left (read on the same `tx`,
 * or, for a delete, the state just before it), so the event is built from what
 * the transaction really wrote.
 */
export type InIncidentTransaction = (args: {
  tx: OutboxExecutor;
  incident: ComparableIncident;
}) => Promise<void>;

/**
 * Build the `inTransaction` hook of an incident write: records the lifecycle
 * event through the write's `tx`.
 *
 * - `created` / `deleted` announce the snapshot as is.
 * - `updated` announces the fields that differ from `before` (the incident as
 *   it was, read by the caller before the write) plus `extra` (fields a
 *   snapshot cannot show, e.g. the timeline `updates`, the `links`);
 *   without a `before` it announces `extra` alone. A write that changed
 *   nothing records nothing.
 */
export function announceInTransaction({
  emitHook,
  event,
  before,
  extra = [],
}: {
  emitHook: EmitHookFn | undefined;
  event: "created" | "updated" | "deleted";
  before?: ComparableIncident;
  extra?: readonly string[];
}): InIncidentTransaction {
  return async ({ tx, incident }) => {
    if (event === "updated") {
      await emitIncidentLifecycle({
        emitHook,
        change: {
          event,
          incident,
          changedFields: before
            ? incidentChangedFields({ before, after: incident, extra })
            : [...extra],
          removedSystemIds: removedSystemIdsOf({ before, after: incident }),
        },
        tx,
      });
      return;
    }
    await emitIncidentLifecycle({ emitHook, change: { event, incident }, tx });
  };
}
