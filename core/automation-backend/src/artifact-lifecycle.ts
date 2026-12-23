/**
 * The artifact lifecycle: an artifact type may declare `closesWhen` (via
 * `defineArtifactType`), tying each artifact to one entity of the owning
 * plugin (the incident artifact to its incident). When that entity reaches a
 * final state, every open artifact tracking it closes.
 *
 * State and scale:
 *   - The marker (`lifecycle_entity = <kind>:<id>`) and `closed_at` live in
 *     the shared `automation_artifacts` table; a close is one set-based,
 *     idempotent UPDATE, so every pod reads the same open/closed answer.
 *   - Entity changes arrive through `onEntityChanged` in WORK-QUEUE mode: one
 *     pod in the cluster handles each change (retried on failure).
 *   - The boot backfill is idempotent and set-based; concurrent pods writing
 *     the same marker / close is harmless.
 */
import type { Logger } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";

import { lifecycleEntityMarker, type ArtifactLifecycle, type RegisteredArtifactType } from "@checkstack/automation-backend-api";
import type { ArtifactStore } from "./artifact-store";
import type { OnEntityChanged } from "@checkstack/automation-backend-api";

/** A registered type that declares a lifecycle, with that lifecycle narrowed. */
export interface LifecycleArtifactType {
  qualifiedId: string;
  lifecycle: ArtifactLifecycle;
}

/** The lifecycle types, grouped by the entity kind whose changes close them. */
export function lifecycleTypesByKind(
  types: ReadonlyArray<RegisteredArtifactType>,
): Map<string, LifecycleArtifactType[]> {
  const byKind = new Map<string, LifecycleArtifactType[]>();
  for (const type of types) {
    if (!type.lifecycle) continue;
    const list = byKind.get(type.lifecycle.entityKind) ?? [];
    list.push({ qualifiedId: type.qualifiedId, lifecycle: type.lifecycle });
    byKind.set(type.lifecycle.entityKind, list);
  }
  return byKind;
}

/**
 * Close the artifacts one entity change ends: for every lifecycle type of the
 * change's kind whose `isClosed` holds for the new state (a tombstone passes
 * `null`), close the open artifacts tracking that entity. Returns how many
 * closed.
 */
export async function closeArtifactsForChange({
  change,
  types,
  store,
}: {
  change: { kind: string; id: string; next: Record<string, unknown> | null };
  types: ReadonlyArray<LifecycleArtifactType>;
  store: Pick<ArtifactStore, "closeByLifecycleEntity">;
}): Promise<number> {
  const closing = types
    .filter((type) => type.lifecycle.entityKind === change.kind)
    .filter((type) => type.lifecycle.isClosed(change.next))
    .map((type) => type.qualifiedId);
  if (closing.length === 0) return 0;
  return store.closeByLifecycleEntity({
    markers: [lifecycleEntityMarker({ entityKind: change.kind, entityId: change.id })],
    artifactTypes: closing,
  });
}

/** Worker group of the lifecycle closer (one per kind, so kinds never share a claim). */
export function lifecycleWorkerGroup(kind: string): string {
  return `automation-artifact-lifecycle:${kind}`;
}

/**
 * Subscribe the lifecycle closer to every entity kind a registered artifact
 * type tracks. Work-queue delivery: exactly one pod handles each change.
 * Returns the unsubscribe handles.
 */
export function subscribeArtifactLifecycle({
  types,
  onEntityChanged,
  store,
  logger,
}: {
  types: ReadonlyArray<RegisteredArtifactType>;
  onEntityChanged: OnEntityChanged;
  store: Pick<ArtifactStore, "closeByLifecycleEntity">;
  logger: Pick<Logger, "debug">;
}): Array<() => Promise<void>> {
  const unsubscribes: Array<() => Promise<void>> = [];
  for (const [kind, kindTypes] of lifecycleTypesByKind(types)) {
    unsubscribes.push(
      onEntityChanged({
        kind,
        delivery: { mode: "work-queue", workerGroup: lifecycleWorkerGroup(kind), staleAfterSeconds: "never" },
        handler: async (change) => {
          const closed = await closeArtifactsForChange({
            change,
            types: kindTypes,
            store,
          });
          if (closed > 0) {
            logger.debug(
              `closed ${closed} automation artifact(s) tracking ${kind} ${change.id}`,
            );
          }
        },
      }),
    );
  }
  return unsubscribes;
}

/** Entity ids read per plugin `read` call during the boot reconcile. */
const RECONCILE_READ_BATCH = 500;

/**
 * Boot reconcile for lifecycle types: give open artifacts recorded before the
 * marker existed (or before their type declared a lifecycle) their marker,
 * then re-check EVERY open artifact of the type and close those whose entity
 * is already done (read through the kind's plugin `read`; a missing entity
 * counts as gone). Catches changes missed while no pod was subscribed.
 * Idempotent and set-based. Fail-open per type: an error is logged and the
 * next boot retries.
 */
export async function reconcileLifecycleArtifacts({
  types,
  store,
  resolverFor,
  logger,
}: {
  types: ReadonlyArray<RegisteredArtifactType>;
  store: Pick<
    ArtifactStore,
    "backfillLifecycleEntity" | "openLifecycleEntityIds" | "closeByLifecycleEntity"
  >;
  resolverFor: (
    kind: string,
  ) => ((ids: ReadonlyArray<string>) => Promise<Record<string, Record<string, unknown>>>) | undefined;
  logger: Pick<Logger, "warn" | "info">;
}): Promise<number> {
  let closedTotal = 0;
  for (const type of types) {
    const { lifecycle } = type;
    if (!lifecycle) continue;
    try {
      await store.backfillLifecycleEntity({
        artifactType: type.qualifiedId,
        entityKind: lifecycle.entityKind,
        idField: lifecycle.idField,
      });
      const entityIds = await store.openLifecycleEntityIds({
        artifactType: type.qualifiedId,
        entityKind: lifecycle.entityKind,
      });
      if (entityIds.length === 0) continue;
      const read = resolverFor(lifecycle.entityKind);
      if (!read) continue;
      const done: string[] = [];
      for (let start = 0; start < entityIds.length; start += RECONCILE_READ_BATCH) {
        const batch = entityIds.slice(start, start + RECONCILE_READ_BATCH);
        const states = await read(batch);
        done.push(...batch.filter((id) => lifecycle.isClosed(states[id] ?? null)));
      }
      if (done.length === 0) continue;
      const closed = await store.closeByLifecycleEntity({
        markers: done.map((id) =>
          lifecycleEntityMarker({ entityKind: lifecycle.entityKind, entityId: id }),
        ),
        artifactTypes: [type.qualifiedId],
      });
      closedTotal += closed;
      logger.info(
        `closed ${closed} earlier ${type.qualifiedId} artifact(s) whose ${lifecycle.entityKind} was already done`,
      );
    } catch (error) {
      logger.warn(
        `artifact lifecycle reconcile for ${type.qualifiedId} failed; retrying next boot: ${extractErrorMessage(error)}`,
      );
    }
  }
  return closedTotal;
}
