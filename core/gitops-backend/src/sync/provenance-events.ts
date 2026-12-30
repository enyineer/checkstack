import type { SafeDatabase } from "@checkstack/backend-api";
import type {
  ProvenanceEvent,
  ProvenanceEventOutcome,
} from "@checkstack/gitops-common";
import { and, desc, eq, inArray, lt, notInArray } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import * as schema from "../schema";
import { PROVENANCE_EVENTS_PER_ENTITY } from "./provenance-event.logic";

type Db = SafeDatabase<typeof schema>;

/** What a sync-history listener learns: which entity got a new event. */
export interface SyncEventAnnouncement {
  namespace: string;
  kind: string;
  entityId: string;
}

type SyncEventListener = (event: SyncEventAnnouncement) => void;

// Pod-local wiring handle (the real `emitHook` is only injectable in
// afterPluginsReady), never queryable state.
let syncEventListener: SyncEventListener | undefined;

/** Bind the listener told after every appended sync-history event. */
export function bindSyncEventListener(listener: SyncEventListener | undefined) {
  syncEventListener = listener;
}

/** The fields of one sync-history event to append. */
export interface NewProvenanceEvent {
  provenanceId: string | null;
  namespace: string;
  kind: string;
  entityId: string;
  entityName: string;
  providerId: string;
  repository: string;
  filePath: string;
  hash: string;
  previousHash: string | null;
  outcome: ProvenanceEventOutcome;
  errorMessage: string | null;
}

/**
 * Append one sync-history event and prune the entity's history to the newest
 * {@link PROVENANCE_EVENTS_PER_ENTITY} (bounded growth without a retention
 * job). Both statements use the `(kind, entity_id, at desc)` index.
 */
export async function appendProvenanceEvent({
  db,
  event,
  now = new Date(),
}: {
  db: Db;
  event: NewProvenanceEvent;
  now?: Date;
}): Promise<void> {
  await db.insert(schema.provenanceEvents).values({
    id: uuidv4(),
    ...event,
    at: now,
  });
  const keep = db
    .select({ id: schema.provenanceEvents.id })
    .from(schema.provenanceEvents)
    .where(
      and(
        eq(schema.provenanceEvents.namespace, event.namespace),
        eq(schema.provenanceEvents.kind, event.kind),
        eq(schema.provenanceEvents.entityId, event.entityId),
      ),
    )
    .orderBy(desc(schema.provenanceEvents.at), desc(schema.provenanceEvents.id))
    .limit(PROVENANCE_EVENTS_PER_ENTITY);
  await db
    .delete(schema.provenanceEvents)
    .where(
      and(
        eq(schema.provenanceEvents.namespace, event.namespace),
        eq(schema.provenanceEvents.kind, event.kind),
        eq(schema.provenanceEvents.entityId, event.entityId),
        notInArray(schema.provenanceEvents.id, keep),
      ),
    );
  try {
    syncEventListener?.({
      namespace: event.namespace,
      kind: event.kind,
      entityId: event.entityId,
    });
  } catch {
    // Announcing is informational; it must never fail the sync.
  }
}

/** Sync history of entities of one kind, newest first. */
export async function listProvenanceEvents({
  db,
  namespace,
  kind,
  entityIds,
  limit,
  before,
}: {
  db: Db;
  namespace: string;
  kind: string;
  entityIds: string[];
  limit: number;
  before?: Date;
}): Promise<ProvenanceEvent[]> {
  const filters = [
    eq(schema.provenanceEvents.namespace, namespace),
    eq(schema.provenanceEvents.kind, kind),
    inArray(schema.provenanceEvents.entityId, entityIds),
  ];
  if (before) filters.push(lt(schema.provenanceEvents.at, before));
  const rows = await db
    .select()
    .from(schema.provenanceEvents)
    .where(and(...filters))
    .orderBy(desc(schema.provenanceEvents.at), desc(schema.provenanceEvents.id))
    .limit(limit);
  return rows.map((row) => toProvenanceEvent(row));
}

/** Map a `provenance_events` row to the wire shape. */
export function toProvenanceEvent(
  row: typeof schema.provenanceEvents.$inferSelect,
): ProvenanceEvent {
  return {
    id: row.id,
    namespace: row.namespace,
    kind: row.kind,
    entityId: row.entityId,
    entityName: row.entityName,
    providerId: row.providerId,
    repository: row.repository,
    filePath: row.filePath,
    at: row.at,
    hash: row.hash,
    previousHash: row.previousHash,
    outcome: row.outcome as ProvenanceEventOutcome,
    errorMessage: row.errorMessage,
  };
}
