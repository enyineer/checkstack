import { ORPCError } from "@orpc/server";
import type { AuthUser, EmitHookFn } from "@checkstack/backend-api";
import type {
  ProblemLinkHandle,
  ProblemMuteHandle,
  ProblemLinkTypeExtensionPoint,
  ProblemMuteSourceExtensionPoint,
} from "@checkstack/problems-backend-api";
import {
  incidentLinkLabel,
  incidentProblemLink,
  problemEventUpdateText,
  problemLinkedUpdateText,
} from "@checkstack/incident-common";
import type { IncidentService } from "./service";
import { announceInTransaction, type InIncidentTransaction } from "./hooks";

/**
 * Incidents on the problems platform:
 *
 * - the `incident.incident` LINK TYPE: problems an incident was opened from or
 *   linked to. Each linked problem's lifecycle (opened again, recovered, still
 *   open after the silence ended, ...) lands on the incident timeline as an
 *   INTERNAL update, once per event (keyed by the outbox idempotency key).
 * - the `incident.suppression` MUTE SOURCE: an active incident with "Suppress
 *   notifications" silences problems of its systems that OPEN while it is
 *   active, for their whole life, and links them to the incident. Problems
 *   that were already announced keep their "recovered". When the incident
 *   changes (resolved, suppression off, a system removed, deleted) the mute is
 *   asked again; a problem it no longer covers sends one "still open".
 */
export function wireIncidentProblems({
  linkTypes,
  muteSources,
  service,
  emitHook,
  onTimelineChanged,
}: {
  linkTypes: ProblemLinkTypeExtensionPoint;
  muteSources: ProblemMuteSourceExtensionPoint;
  service: Pick<IncidentService, "addProblemEventUpdate" | "findSuppressingIncident">;
  /**
   * Records the incident's `updated` event (the timeline entry) through the
   * write's own transaction. `undefined` (tests without a bus) records nothing.
   */
  emitHook: EmitHookFn | undefined;
  /** Invalidate caches and tell open pages after a timeline write. */
  onTimelineChanged: (args: { incidentId: string; systemIds: string[] }) => Promise<void>;
}): { links: ProblemLinkHandle; mute: ProblemMuteHandle } {
  const links = linkTypes.register({
    linkType: incidentProblemLink,
    onProblemEvent: async ({ objectId, eventType, note, title, href, idempotencyKey }) => {
      const added = await service.addProblemEventUpdate({
        incidentId: objectId,
        message: problemEventUpdateText({ eventType, title, href, note }),
        sourceKey: idempotencyKey,
        options: {
          inTransaction: announceInTransaction({
            emitHook,
            event: "updated",
            extra: ["updates"],
          }),
        },
      });
      if (added) await onTimelineChanged({ incidentId: objectId, systemIds: added.systemIds });
    },
  });
  const mute = muteSources.register({
    source: {
      id: "suppression",
      noun: "incident",
      linkType: incidentProblemLink,
      mutedFor: async ({ systemId }) => {
        // Incident suppression is per system: problems without a system (a
        // satellite, a queue) are never silenced by an incident.
        if (!systemId) return null;
        const incident = await service.findSuppressingIncident(systemId);
        return incident ? { id: incident.id, label: incidentLinkLabel(incident) } : null;
      },
    },
  });
  return { links, mute };
}

/** The acting principal of a handler; problem reads are checked with it. */
export function actorOf({ user }: { user: AuthUser | undefined }): AuthUser {
  if (!user) throw new ORPCError("UNAUTHORIZED", { message: "Sign in to link problems" });
  return user;
}

/** The link handle, or a clear error where the problems platform is absent (tests). */
export function requireLinks({
  links,
}: {
  links: ProblemLinkHandle | undefined;
}): ProblemLinkHandle {
  if (!links) {
    throw new ORPCError("PRECONDITION_FAILED", { message: "Problems are not available" });
  }
  return links;
}

/**
 * Link problems to an incident (already checked readable by `actor`) and post
 * ONE internal update naming the newly linked ones. Returns how many were new.
 */
export async function linkProblemsToIncident({
  links,
  service,
  incident,
  problemIds,
  actor,
  verb,
  userId,
  inTransaction,
}: {
  links: ProblemLinkHandle;
  service: Pick<IncidentService, "addUpdate">;
  incident: { id: string; number: number; title: string };
  problemIds: string[];
  actor: AuthUser;
  verb: "opened" | "linked";
  userId: string | undefined;
  /** Records the incident's `updated` event through the timeline write's transaction. */
  inTransaction?: InIncidentTransaction;
}): Promise<number> {
  const alreadyLinked = await links.listLinked({ objectId: incident.id, actor });
  const before = new Set(alreadyLinked.map((problem) => problem.id));
  const fresh = [...new Set(problemIds)].filter((id) => !before.has(id));
  if (fresh.length === 0) return 0;
  const label = incidentLinkLabel(incident);
  for (const problemId of fresh) {
    await links.link({ problemId, objectId: incident.id, label });
  }
  const nowLinked = await links.listLinked({ objectId: incident.id, actor });
  const linked = nowLinked.filter((problem) => fresh.includes(problem.id));
  await service.addUpdate(
    {
      incidentId: incident.id,
      message: problemLinkedUpdateText({ problems: linked, verb }),
      visibility: "internal",
    },
    userId,
    { inTransaction },
  );
  return fresh.length;
}
