import type { SignalService } from "@checkstack/signal-common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { AuthApi } from "@checkstack/auth-common";
import type { InferClient, Logger } from "@checkstack/common";
import type { NotificationApi } from "@checkstack/notification-common";
import {
  MAINTENANCE_UPDATED,
  type MaintenanceStatus,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import type { MaintenanceCache } from "./cache";
import {
  notifyAffectedSystems,
  upsertMaintenanceFollowResource,
} from "./notifications";

/** What open pages are told changed. */
export interface MaintenanceChange {
  maintenanceId: string;
  systemIds: string[];
  /** `closed` doubles for a delete. */
  action: "created" | "updated" | "closed";
}

/** What followers are told happened to a window. */
export type MaintenanceVerb = "created" | "started" | "completed" | "updated";

/** The verb of a timeline entry, from the status before and the one it sets. */
export function timelineVerb({
  previousStatus,
  statusChange,
}: {
  previousStatus: MaintenanceStatus | undefined;
  statusChange: MaintenanceStatus | undefined;
}): Exclude<MaintenanceVerb, "created"> {
  if (!statusChange || previousStatus === statusChange) return "updated";
  if (statusChange === "in_progress") return "started";
  return statusChange === "completed" ? "completed" : "updated";
}

/**
 * Everything that follows a COMMITTED maintenance write, for every writer (the
 * RPC router and the automation actions), so a window an automation schedules
 * reaches the same people and pages as one a person schedules. The order is
 * fixed: caches, then the signal open pages refetch on, then followers.
 */
export interface MaintenanceAftermath {
  /** Drop caches and tell open pages; followers hear nothing. */
  refresh(change: MaintenanceChange): Promise<void>;
  created(args: { maintenance: MaintenanceWithSystems }): Promise<void>;
  /** A changed window. `verb` tells followers; without it nobody is told. */
  changed(args: {
    /** The window before; its systems are refreshed too. */
    before?: Pick<MaintenanceWithSystems, "title" | "systemIds">;
    maintenance: MaintenanceWithSystems;
    action?: "updated" | "closed";
    verb?: Exclude<MaintenanceVerb, "created">;
    message?: string;
    /** Who may read `message`; defaults to everyone. */
    visibility?: "public" | "logged_in";
  }): Promise<void>;
}

export function createMaintenanceAftermath({
  signalService,
  catalogClient,
  notificationClient,
  authClient,
  logger,
  cache,
}: {
  signalService: Pick<SignalService, "broadcast">;
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<typeof NotificationApi>;
  authClient: Pick<InferClient<typeof AuthApi>, "listPrivateObjectIds">;
  logger: Logger;
  cache: Pick<MaintenanceCache, "invalidateForMutation">;
}): MaintenanceAftermath {
  const resolveSystemNames = async (
    systemIds: readonly string[],
  ): Promise<Map<string, string>> => {
    const systemNames = new Map<string, string>();
    await Promise.all(
      [...new Set(systemIds)].map(async (systemId) => {
        try {
          const system = await catalogClient.getSystem({ systemId });
          if (system?.name) systemNames.set(systemId, system.name);
        } catch {
          // The notification falls back to the id.
        }
      }),
    );
    return systemNames;
  };

  const notify = async ({
    maintenance,
    verb,
    message,
    visibility,
  }: {
    maintenance: MaintenanceWithSystems;
    verb: MaintenanceVerb;
    message?: string;
    visibility?: "public" | "logged_in";
  }) =>
    notifyAffectedSystems({
      catalogClient,
      notificationClient,
      authClient,
      logger,
      maintenanceId: maintenance.id,
      maintenanceTitle: maintenance.title,
      description: maintenance.description,
      startAt: maintenance.startAt,
      endAt: maintenance.endAt,
      systemIds: maintenance.systemIds,
      systemNames: await resolveSystemNames(maintenance.systemIds),
      action: verb,
      updateMessage: message,
      updateVisibility: visibility,
    });

  const refresh: MaintenanceAftermath["refresh"] = async (change) => {
    await cache.invalidateForMutation({
      maintenanceId: change.maintenanceId,
      systemIds: change.systemIds,
    });
    await signalService.broadcast({
      signal: MAINTENANCE_UPDATED,
      payload: change,
    });
  };

  // Follow lists show the window's current title.
  const updateFollowLabel = (maintenance: MaintenanceWithSystems) =>
    upsertMaintenanceFollowResource({
      notificationClient,
      logger,
      maintenanceId: maintenance.id,
      title: maintenance.title,
    });

  return {
    refresh,
    async created({ maintenance }) {
      await refresh({
        maintenanceId: maintenance.id,
        systemIds: maintenance.systemIds,
        action: "created",
      });
      await updateFollowLabel(maintenance);
      await notify({ maintenance, verb: "created" });
    },
    async changed({ before, maintenance, action = "updated", verb, message, visibility }) {
      await refresh({
        maintenanceId: maintenance.id,
        systemIds: [
          ...new Set([...(before?.systemIds ?? []), ...maintenance.systemIds]),
        ],
        action,
      });
      if (before && before.title !== maintenance.title) {
        await updateFollowLabel(maintenance);
      }
      if (verb) await notify({ maintenance, verb, message, visibility });
    },
  };
}
