import type { AuthUser } from "@checkstack/backend-api";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import type { TriageWallCreator } from "@checkstack/triage-backend-api";
import type { TriageService } from "./service";

/** The wall-link creator as the principal triage's per-source gate understands. */
export function creatorAsPrincipal({
  creator,
}: {
  creator: TriageWallCreator;
}): AuthUser {
  return {
    type: "user",
    id: creator.id,
    name: creator.name,
    roles: [...creator.roles],
    accessRules: [...creator.accessRules],
    teamIds: [...creator.teamIds],
  };
}

/**
 * An issue reader bound to a wall link's CREATOR (handler-enforced authz, pinned
 * by `creator-issues.test.ts`).
 *
 * It runs the same `getIssues` a signed-in session runs, with the creator as
 * the principal, so every source is gated by the creator's own global rules or
 * team grants: an issue from a source the creator may not read never reaches a
 * view, and so never shapes a status shown on an anonymous wall screen.
 * Acknowledged and snoozed systems are included: a wall shows reality, and a
 * snooze is personal to one signed-in user.
 */
export function createCreatorIssueReader({
  service,
  creator,
}: {
  service: Pick<TriageService, "getIssues">;
  creator: TriageWallCreator;
}): TriageCreatorIssueReader {
  const principal = creatorAsPrincipal({ creator });
  return async ({ systemIds, environmentId }) => {
    if (systemIds.length === 0) return [];
    const { groups } = await service.getIssues({
      principal,
      input: {
        systemIds: [...systemIds],
        environmentId: environmentId ?? null,
        includeAcknowledged: true,
        includeSnoozed: true,
      },
    });
    return groups;
  };
}
