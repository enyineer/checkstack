import {
  OUTWARD_STALE_AFTER_SECONDS,
  isStale,
  notFound,
  type resolveActor,
} from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type { AddMaintenanceUpdateInput } from "@checkstack/maintenance-common";
import { timelineVerb, type MaintenanceAftermath } from "./aftermath";
import {
  readMaintenanceEntityState,
  writeMaintenanceEntity,
  type MaintenanceEntityState,
} from "./entity";
import type { MaintenanceService } from "./service";

export interface PostUpdateDeps {
  service: Pick<MaintenanceService, "getManyEntityStates" | "getMaintenance">;
  entityHandle: EntityHandle<MaintenanceEntityState> | undefined;
  aftermath: Pick<MaintenanceAftermath, "changed">;
}

/**
 * Post a timeline entry and do everything that follows from it, for the
 * `addUpdate` procedure and the status-transition job.
 *
 * `write` does the database write and says whether there was one. It runs
 * through the reactive `maintenance` entity (§10.2): the deriver fires
 * `maintenance.updated` purely from the entity diff, so when the status and the
 * window are unchanged no event fires.
 */
export async function postMaintenanceUpdate({
  service,
  entityHandle,
  aftermath,
  actor,
  input,
  write,
}: PostUpdateDeps & {
  actor: ReturnType<typeof resolveActor>;
  input: AddMaintenanceUpdateInput;
  write: () => Promise<boolean>;
}): Promise<boolean> {
  // The STORED status before the update. The status a window reads as follows
  // the clock, so by the time the scheduled job posts "started" or "completed"
  // it already reads that way.
  const stored = input.statusChange
    ? await service.getManyEntityStates([input.maintenanceId])
    : {};
  const previousStatus = stored[input.maintenanceId]?.status;

  // Leaves the entity write without a state. Returning the current state would
  // record a change another writer made in the meantime a second time, as if it
  // came from `actor`.
  const nothingWritten = new Error("Nothing was written");
  let maintenance: Awaited<ReturnType<typeof service.getMaintenance>>;
  try {
    await writeMaintenanceEntity({
      handle: entityHandle,
      maintenanceId: input.maintenanceId,
      opts: { actor, occurredAt: input.occurredAt },
      apply: async () => {
        if (!(await write())) throw nothingWritten;
        maintenance = await service.getMaintenance(input.maintenanceId);
        // The maintenance must exist (the update FK-references it); guard for
        // the type and to fail loudly if it vanished mid-write.
        if (!maintenance) throw notFound({ what: "Maintenance" });
        return readMaintenanceEntityState({ service, written: maintenance });
      },
    });
  } catch (error) {
    if (error === nothingWritten) return false;
    throw error;
  }
  if (!maintenance) throw notFound({ what: "Maintenance" });

  // An internal-only operator note never reaches followers, and neither does
  // news that is no longer news.
  const late =
    input.occurredAt !== undefined &&
    isStale({
      since: input.occurredAt,
      staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
    });
  await aftermath.changed({
    maintenance,
    action: input.statusChange === "completed" ? "closed" : "updated",
    verb:
      input.visibility === "internal" || late
        ? undefined
        : timelineVerb({ previousStatus, statusChange: input.statusChange }),
    message: input.message,
    visibility: input.visibility === "logged_in" ? "logged_in" : "public",
  });
  return true;
}
