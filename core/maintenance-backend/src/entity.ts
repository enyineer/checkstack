/**
 * The reactive `maintenance` entity (reactive automation engine §10.2).
 *
 * Model B PLUGIN-BACKED entity: the `maintenances` + `maintenance_systems`
 * tables are authoritative AND ARE the entity's current-state storage — there
 * is NO framework `entity_state` row for a maintenance window.
 * `defineEntity({ read })` makes that plugin state reactive: every
 * reactive-state write goes through `handle.mutate`, whose `apply()` performs
 * the REAL `maintenances`/junction write via the maintenance service (the
 * plugin's own db/tx) and returns the resulting `{ status, systemIds, startAt,
 * endAt }`. The framework snapshots `prev` via `read`, appends the transition
 * log (its own db), and emits `ENTITY_CHANGED`. The change → trigger-event
 * deriver reproduces `maintenance.created` / `.updated` so automations keep
 * firing.
 */
import { entityKind } from "@checkstack/common";
import { catalogAccess } from "@checkstack/catalog-common";
import { z } from "zod";
import {
  maintenanceAccess,
  MaintenanceStatusEnum,
  type MaintenanceStatus,
} from "@checkstack/maintenance-common";
import type {
  EntityChangeOf,
  EntityHandle,
  EntityMutationOpts,
  EntityRead,
} from "@checkstack/automation-backend-api";
import {
  defineEntityType,
  withEntityRemove,
  withEntityWrite,
} from "@checkstack/automation-backend-api";

import type { MaintenanceService } from "./service";

/** Globally-unique entity kind for a maintenance window. */
export const MAINTENANCE_ENTITY_KIND = entityKind("maintenance");

/**
 * Qualified trigger event ids the deriver maps to — `${pluginId}.${triggerId}`
 * for the (now-removed) `created` / `updated` triggers. Automations reference
 * these strings in `definition.triggers[].event`, so the deriver MUST return
 * them verbatim for Stage-1 routing to match.
 */

/**
 * Reactive state of a maintenance window (reactive automation engine §10.2).
 * `startAt` / `endAt` are ISO strings (the `read` accessor serializes the
 * service's `Date` columns; the `apply()` return uses {@link
 * readMaintenanceEntityState} to do the same).
 */
export const maintenanceEntityStateSchema = z.object({
  status: MaintenanceStatusEnum,
  systemIds: z.array(z.string()),
  startAt: z.string(),
  endAt: z.string(),
});

export type MaintenanceEntityState = z.infer<
  typeof maintenanceEntityStateSchema
>;

/** The reactive `maintenance` entity: its kind and state schema. */
export const maintenanceEntity = defineEntityType({
  kind: MAINTENANCE_ENTITY_KIND,
  state: maintenanceEntityStateSchema,
  // Nobody holds a role on a deleted window any more; its systems still tell
  // who could see it.
  readRequires: ({ id, state, deleted }) =>
    deleted
      ? [{ rule: catalogAccess.system.read, ids: state.systemIds }]
      : [{ rule: maintenanceAccess.maintenance.read, ids: [id] }],
});

/**
 * Project a freshly-written maintenance row onto the reactive `{ status,
 * systemIds, startAt, endAt }` subset. Accepts either `Date` (service return
 * shape) or already-ISO strings. It keeps the row's status, which on a service
 * return is the one the clock says: an `apply()` returns {@link
 * readMaintenanceEntityState} instead.
 */
export function toMaintenanceEntityState(row: {
  status: MaintenanceStatus;
  systemIds: string[];
  startAt: Date | string;
  endAt: Date | string;
}): MaintenanceEntityState {
  return {
    status: row.status,
    systemIds: row.systemIds,
    startAt:
      row.startAt instanceof Date ? row.startAt.toISOString() : row.startAt,
    endAt: row.endAt instanceof Date ? row.endAt.toISOString() : row.endAt,
  };
}

/**
 * The reactive state right after a write: the `apply()` return for
 * `handle.mutate`. It is read the same way as the state before the write (the
 * STORED status), so a window whose start has passed but is not flipped yet does
 * not look started by an unrelated edit, and then started again by the job that
 * flips it. `written` stands in when the row is gone by now.
 */
export async function readMaintenanceEntityState({
  service,
  written,
}: {
  service: Pick<MaintenanceService, "getManyEntityStates">;
  written: Parameters<typeof toMaintenanceEntityState>[0] & { id: string };
}): Promise<MaintenanceEntityState> {
  const states = await service.getManyEntityStates([written.id]);
  return states[written.id] ?? toMaintenanceEntityState(written);
}

/**
 * Map a `maintenance` entity change to the domain-named `trigger.payload` the
 * maintenance triggers declare via `payloadSchema` (`maintenanceId`, `status`,
 * `systemIds`, `startAt`, `endAt`). Restores the keys operators read
 * (`trigger.payload.maintenanceId`, `.status`, …) that the generic change shape
 * omits, so an entity-driven maintenance trigger sees the same documented
 * payload the four migrated lifecycle domains do.
 *
 * `maintenanceId` is the entity id; the remaining fields read off `next` (a
 * tombstone fires no event, so `next` is always present when a trigger fires).
 * The reactive subset is `{ status, systemIds, startAt, endAt }`, so the
 * descriptive fields the old hook carried (`title`, `description`) are NOT
 * derivable from a change and are declared OPTIONAL on the payload schemas.
 */
export function maintenanceChangeToPayload(
  changed: EntityChangeOf<MaintenanceEntityState>,
): MaintenanceEntityState & { maintenanceId: string } {
  // A tombstone carries no `next`; it describes the window as it was.
  const state = changed.next ?? changed.prev;
  if (!state) {
    throw new Error(
      "A maintenance change has neither prev nor next", { cause: { id: changed.id } }
    );
  }
  return {
    maintenanceId: changed.id,
    status: state.status,
    systemIds: state.systemIds,
    startAt: state.startAt,
    endAt: state.endAt,
  };
}

/**
 * Build the PLUGIN-BACKED `read` accessor for the `maintenance` entity. Routes
 * straight to the service's batched authoritative read — no framework storage.
 */
export function createMaintenanceEntityRead(
  service: MaintenanceService,
): EntityRead<MaintenanceEntityState> {
  return (ids) => service.getManyEntityStates(ids);
}

/**
 * Drive a reactive-state maintenance write through `handle.mutate` (§10.2).
 * `apply` performs the REAL `maintenances`/junction write via the service (the
 * plugin's own db/tx) and returns the new reactive state. The framework
 * snapshots `prev`, appends the transition log, and emits `ENTITY_CHANGED`
 * (the deriver turns that into `maintenance.created/.updated`).
 *
 * When no handle is available (tests construct the router without one), the
 * write still runs — the entity reactivity is layered on top, never required
 * for the underlying write to succeed.
 */
export async function writeMaintenanceEntity(args: {
  handle: EntityHandle<MaintenanceEntityState> | undefined;
  maintenanceId: string;
  opts?: EntityMutationOpts;
  apply: () => Promise<MaintenanceEntityState>;
}): Promise<void> {
  const { handle, maintenanceId, opts, apply } = args;
  await withEntityWrite({ handle, id: maintenanceId, opts, apply });
}

/**
 * Drive a maintenance tombstone through `handle.remove` (§10.2). `apply`
 * performs the REAL delete via the service; the framework records the
 * tombstone transition and emits a tombstone change (the deriver fires
 * nothing — the old domain never emitted a hook on delete). Without a handle,
 * the delete still runs.
 */
export async function removeMaintenanceEntity(args: {
  handle: EntityHandle<MaintenanceEntityState> | undefined;
  maintenanceId: string;
  opts?: EntityMutationOpts;
  apply: () => Promise<void>;
}): Promise<void> {
  const { handle, maintenanceId, opts, apply } = args;
  await withEntityRemove({ handle, id: maintenanceId, opts, apply });
}
