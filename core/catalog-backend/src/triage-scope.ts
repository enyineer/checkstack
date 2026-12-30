import {
  credentialCoversRule,
  listAccessibleInBatches,
  type AuthUser,
} from "@checkstack/backend-api";
import {
  isAccessRuleSatisfied,
  qualifyResourceType,
  resolveRoute,
} from "@checkstack/common";
import {
  catalogAccess,
  catalogRoutes,
  pluginMetadata,
} from "@checkstack/catalog-common";
import { type TriageSystemDescription, type TriageSystemDirectory } from "@checkstack/triage-backend-api/host";
import { isGuestPrincipal, principalGrantedRuleIds, type TriageScopeProvider } from "@checkstack/triage-backend-api";

/** The catalog's grant key for systems (`catalog.system`). */
export const SYSTEM_OBJECT_TYPE = qualifyResourceType({ pluginId: pluginMetadata.pluginId, resource: catalogAccess.system.read.resource });

/** The slice of auth's S2S client the catalog's triage wiring needs. */
export interface TriageAuthClient {
  listObjectsForTeams(input: {
    objectType: string;
    teamIds: string[];
    relations: Array<"viewer" | "editor" | "owner">;
  }): Promise<{ objectIds: string[] }>;
  getObjectOwners(input: {
    objectType: string;
    objectIds: string[];
    /** An object without an owning team reports an editor team (`relation: "editor"`). */
    fallbackToEditors?: boolean;
  }): Promise<{
    owners: Array<{
      objectId: string;
      teamId: string;
      teamName: string;
      relation?: "owner" | "editor";
    }>;
  }>;
  listAccessibleObjectIds(input: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    objectIds: string[];
    action: "read" | "operate" | "manage";
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
  /** Every team-private object id of a type (the anonymous privacy filter). */
  listPrivateObjectIds(input: { objectType: string }): Promise<string[]>;
}

/** Durable system reads (the catalog's `systems` table). */
export interface TriageSystemReader {
  listSystemNames(args: {
    systemIds: string[];
  }): Promise<Array<{ id: string; name: string }>>;
  listAllSystemIds(): Promise<string[]>;
  /** Systems assigned to `environmentId` plus systems assigned to no environment. */
  listSystemIdsInEnvironment?(args: {
    environmentId: string;
  }): Promise<string[]>;
  environmentExists?(args: { environmentId: string }): Promise<boolean>;
  /** Name search over the given systems: sorted by name, one page, plus the match count. */
  searchSystemNames?(args: {
    systemIds: string[];
    query: string;
    limit: number;
    offset: number;
  }): Promise<{ systems: Array<{ id: string; name: string }>; total: number }>;
}

/** The principal's team ids, or `null` when it has none / cannot have any. */
const teamIdsOf = (principal: AuthUser): string[] | null => {
  if (principal.type !== "user" && principal.type !== "application") {
    return null;
  }
  const teamIds = principal.teamIds ?? [];
  return teamIds.length > 0 ? teamIds : null;
};

/**
 * The "My teams" Home scope: systems the principal's teams OWN or EDIT
 * (manage-level grants), resolved with one indexed relation-tuple query. A
 * principal with no teams has no "My teams" scope (`unavailable`), so Home
 * falls back to "All".
 */
export function createTeamsTriageScope({
  authClient,
}: {
  authClient: Pick<TriageAuthClient, "listObjectsForTeams">;
}): TriageScopeProvider {
  return {
    id: "catalog.teams",
    label: "My teams",
    summary: "Showing systems owned by your teams",
    emptyText:
      "None of your teams owns or edits a system yet, so My teams is empty.",
    order: 20,
    // The first scope a caller lands on when they have not chosen one, as long
    // as their teams own at least one system.
    defaultCandidate: true,
    // The id before scope ids were qualified (bookmarked `?scope=teams`).
    aliases: ["teams"],
    resolveSystemIds: async ({ principal }) => {
      const teamIds = teamIdsOf(principal);
      if (!teamIds) return { kind: "unavailable" };
      const { objectIds } = await authClient.listObjectsForTeams({
        objectType: SYSTEM_OBJECT_TYPE,
        teamIds,
        relations: ["owner", "editor"],
      });
      return { kind: "systems", systemIds: objectIds };
    },
  };
}

/**
 * The catalog's system directory for triage: names, the system page route and
 * the owning team (one query each, batched over the requested ids), plus the
 * number of systems the principal can read for the "N systems are up" line.
 */
export function createTriageSystemDirectory({
  reader,
  authClient,
}: {
  reader: TriageSystemReader;
  authClient: TriageAuthClient;
}): TriageSystemDirectory {
  /**
   * Every system the principal can read: all for a service, the RPC
   * middleware's own engine (private systems, team grants) for a user or
   * application, `null` for anyone else.
   */
  const listReadableSystemIds = async ({
    principal,
  }: {
    principal: AuthUser;
  }): Promise<string[] | null> => {
    const allIds = await reader.listAllSystemIds();
    if (principal.type === "service") return allIds;
    if (isGuestPrincipal(principal)) {
      // An anonymous visitor holds no team grants: every system when the
      // Anonymous role holds `catalog.system.read`, minus the team-private
      // ones; none otherwise. The same verdict the RPC middleware gives an
      // anonymous list read.
      if (
        !isAccessRuleSatisfied(
          principalGrantedRuleIds(principal),
          catalogAccess.system.read,
        )
      ) {
        return [];
      }
      const privateIds = new Set(
        await authClient.listPrivateObjectIds({
          objectType: SYSTEM_OBJECT_TYPE,
        }),
      );
      return allIds.filter((id) => !privateIds.has(id));
    }
    if (principal.type !== "user" && principal.type !== "application") {
      return null;
    }
    if (allIds.length === 0) return [];
    // An access token uses its user's team roles only for what it was granted.
    if (
      !credentialCoversRule({
        user: principal,
        rule: catalogAccess.system.read.qualifiedId,
      })
    ) {
      return [];
    }
    const hasGlobalAccess = isAccessRuleSatisfied(
      principalGrantedRuleIds(principal),
      catalogAccess.system.read,
    );
    const { id: userId, type: userType } = principal;
    return listAccessibleInBatches({
      objectIds: allIds,
      list: (objectIds) =>
        authClient.listAccessibleObjectIds({
          userId,
          userType,
          objectType: SYSTEM_OBJECT_TYPE,
          objectIds,
          action: "read",
          hasGlobalAccess,
        }),
    });
  };

  return {
    systemsListHref: resolveRoute(catalogRoutes.routes.home),
    searchSystemNames: reader.searchSystemNames
      ? (args) => reader.searchSystemNames!(args)
      : undefined,
    describeSystems: async ({ systemIds }) => {
      if (systemIds.length === 0) return [];
      const [rows, { owners }] = await Promise.all([
        reader.listSystemNames({ systemIds }),
        authClient.getObjectOwners({
          objectType: SYSTEM_OBJECT_TYPE,
          objectIds: systemIds,
          // One batched read: the owning team, else an editor team.
          fallbackToEditors: true,
        }),
      ]);
      const ownerBySystem = new Map(
        owners.map((o) => [
          o.objectId,
          {
            team: { id: o.teamId, name: o.teamName },
            source: o.relation === "editor" ? ("editor" as const) : ("owner" as const),
          },
        ]),
      );
      return rows.map(
        (row): TriageSystemDescription => ({
          id: row.id,
          name: row.name,
          href: resolveRoute(catalogRoutes.routes.systemDetail, {
            systemId: row.id,
          }),
          ownerTeam: ownerBySystem.get(row.id)?.team ?? null,
          ownerSource: ownerBySystem.get(row.id)?.source ?? null,
        }),
      );
    },
    countReadableSystems: async ({ principal }) => {
      const readable = await listReadableSystemIds({ principal });
      return readable === null ? null : readable.length;
    },
    listReadableSystemIds,
    listSystemIdsInEnvironment: reader.listSystemIdsInEnvironment
      ? (args) => reader.listSystemIdsInEnvironment!(args)
      : undefined,
    environmentExists: reader.environmentExists
      ? (args) => reader.environmentExists!(args)
      : undefined,
    listSystemIdsForTeams: async ({ teamIds }) => {
      if (teamIds.length === 0) return [];
      // The same owner/editor relation the "My teams" scope reads.
      const { objectIds } = await authClient.listObjectsForTeams({
        objectType: SYSTEM_OBJECT_TYPE,
        teamIds,
        relations: ["owner", "editor"],
      });
      return objectIds;
    },
  };
}
