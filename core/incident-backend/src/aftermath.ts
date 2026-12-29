import type { SignalService } from "@checkstack/signal-common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { InferClient, Logger } from "@checkstack/common";
import type { NotificationApi } from "@checkstack/notification-common";
import {
  INCIDENT_UPDATED,
  type IncidentStatus,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import type { IncidentCache } from "./cache";
import {
  incidentChangedFields,
  type ComparableIncident,
  type IncidentChange,
} from "./hooks";
import {
  notifyAffectedSystems,
  upsertIncidentFollowResource,
} from "./notifications";

/** What followers are told happened to an incident. */
export type IncidentVerb = "created" | "updated" | "resolved" | "reopened";

/** The verb of a timeline entry, from the status before and the one it sets. */
export function timelineVerb({
  previousStatus,
  statusChange,
}: {
  previousStatus: IncidentStatus | undefined;
  statusChange: IncidentStatus | undefined;
}): Exclude<IncidentVerb, "created"> {
  if (!statusChange || previousStatus === statusChange) return "updated";
  if (statusChange === "resolved") return "resolved";
  return previousStatus === "resolved" ? "reopened" : "updated";
}

/**
 * Everything that follows a COMMITTED incident write, for every writer (the
 * RPC router and the automation actions), so an incident an automation opens
 * reaches the same people and pages as one a person opens. The order is fixed:
 * caches, then the signal open pages refetch on, then followers.
 *
 * The distributed lifecycle hooks are NOT here: a write records them in its own
 * transaction (`announceInTransaction`).
 */
export interface IncidentAftermath {
  /** Drop caches and tell open pages; followers hear nothing. */
  refresh(args: { change: IncidentChange }): Promise<void>;
  created(args: {
    incident: IncidentWithSystems;
    message?: string;
  }): Promise<void>;
  /** A changed incident. `verb` tells followers; without it nobody is told. */
  changed(args: {
    before: ComparableIncident | undefined;
    incident: IncidentWithSystems;
    /** Changed parts a snapshot cannot show (the timeline `updates`). */
    extra?: readonly string[];
    verb?: Exclude<IncidentVerb, "created">;
    message?: string;
  }): Promise<void>;
}

export function createIncidentAftermath({
  signalService,
  catalogClient,
  notificationClient,
  logger,
  cache,
}: {
  signalService: SignalService;
  catalogClient: InferClient<typeof CatalogApi>;
  notificationClient: InferClient<typeof NotificationApi>;
  logger: Logger;
  cache: Pick<IncidentCache, "invalidateForMutation">;
}): IncidentAftermath {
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
    incident,
    verb,
    message,
  }: {
    incident: IncidentWithSystems;
    verb: IncidentVerb;
    message: string | undefined;
  }) =>
    notifyAffectedSystems({
      catalogClient,
      notificationClient,
      logger,
      incidentId: incident.id,
      incidentTitle: incident.title,
      systemIds: incident.systemIds,
      systemNames: await resolveSystemNames(incident.systemIds),
      action: verb,
      severity: incident.severity,
      updateMessage: message,
    });

  const refresh: IncidentAftermath["refresh"] = async ({ change }) => {
    const { incident } = change;
    await cache.invalidateForMutation({
      incidentId: incident.id,
      systemIds: incident.systemIds,
    });
    const action =
      change.event === "updated"
        ? incident.status === "resolved" &&
          change.changedFields.includes("status")
          ? "resolved"
          : "updated"
        : change.event;
    await signalService.broadcast({
      signal: INCIDENT_UPDATED,
      payload: {
        incidentId: incident.id,
        systemIds: incident.systemIds,
        action,
      },
    });
  };

  // Follow lists show the incident's current title.
  const updateFollowLabel = (incident: IncidentWithSystems) =>
    upsertIncidentFollowResource({
      notificationClient,
      logger,
      incidentId: incident.id,
      title: incident.title,
    });

  return {
    refresh,
    async created({ incident, message }) {
      await refresh({ change: { event: "created", incident } });
      await updateFollowLabel(incident);
      await notify({ incident, verb: "created", message });
    },
    async changed({ before, incident, extra = [], verb, message }) {
      await refresh({
        change: {
          event: "updated",
          incident,
          changedFields: before
            ? incidentChangedFields({ before, after: incident, extra })
            : extra,
        },
      });
      if (before?.title !== undefined && before.title !== incident.title) {
        await updateFollowLabel(incident);
      }
      if (verb) await notify({ incident, verb, message });
    },
  };
}
