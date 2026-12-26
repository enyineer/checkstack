import type { ProvenanceEventOutcome } from "@checkstack/gitops-common";

/**
 * How many sync-history events are kept per entity (kind + entity id). Older
 * ones are pruned when a new event is appended, so the table is bounded by
 * `entities x PROVENANCE_EVENTS_PER_ENTITY` without a separate retention job.
 * The history answers "what changed recently", so the newest few dozen syncs
 * are enough.
 */
export const PROVENANCE_EVENTS_PER_ENTITY = 50;

/** The provenance row as it was BEFORE this reconcile wrote it. */
export interface PreviousProvenanceState {
  hash: string;
  status: "synced" | "error" | "orphaned";
  errorMessage: string | null;
  entityId: string;
}

/** Whether an entity id is the placeholder of a never-created entity. */
export function isPendingEntityId(entityId: string): boolean {
  return entityId.startsWith("pending-");
}

/**
 * Prefix of a CLAIM: the provenance row a provider writes, under the short
 * claim lock, before it creates the object of a (kind, name) it does not own
 * yet. Unlike a `pending-` placeholder it counts as the owner in the
 * one-owner-per-name index, so no other provider can create the same name
 * while (or after) this one reconciles, but it names no object yet.
 */
export const CLAIM_ENTITY_ID_PREFIX = "claimed-";

/** Whether an entity id is a claim (owned name, object not created yet). */
export function isClaimEntityId(entityId: string): boolean {
  return entityId.startsWith(CLAIM_ENTITY_ID_PREFIX);
}

/** Whether a provenance entity id names a real platform object. */
export function hasObjectId(entityId: string): boolean {
  return !isPendingEntityId(entityId) && !isClaimEntityId(entityId);
}

/**
 * Decide which sync-history event (if any) a reconcile result produces.
 *
 * - Successful reconcile: `created` the first time an entity really exists
 *   (no previous row, or only a `pending-` placeholder from a failed create);
 *   `updated` when the content hash changed, or when the same content finally
 *   applied after a failed reconcile. A re-sync of an unchanged, synced entity
 *   never reaches the reconciler (fast path), and is never an event.
 * - Failed reconcile: `failed`, unless the previous sync already failed for
 *   the same content with the same error - a broken file retried every sync
 *   interval produces ONE event, not one per interval. Failures of an entity
 *   that never existed (`pending-` id) are not recorded: nothing in the
 *   platform can be looked up by that id.
 */
export function decideProvenanceEvent({
  previous,
  next,
}: {
  previous: PreviousProvenanceState | undefined;
  next:
    | { status: "synced"; hash: string; entityId: string }
    | { status: "error"; hash: string; errorMessage: string; entityId: string };
}): ProvenanceEventOutcome | undefined {
  if (next.status === "synced") {
    if (!previous || !hasObjectId(previous.entityId)) return "created";
    if (previous.hash !== next.hash) return "updated";
    if (previous.status !== "synced") return "updated";
    return undefined;
  }
  if (!hasObjectId(next.entityId)) return undefined;
  if (
    previous &&
    previous.status === "error" &&
    previous.hash === next.hash &&
    previous.errorMessage === next.errorMessage
  ) {
    return undefined;
  }
  return "failed";
}

/** `previous_hash` to store: null when there was no real previous content. */
export function previousHashOf(
  previous: PreviousProvenanceState | undefined,
): string | null {
  if (!previous || previous.hash === "") return null;
  return previous.hash;
}
