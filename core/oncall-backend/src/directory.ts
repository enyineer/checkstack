import type { InferClient } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import type { CachedScope } from "@checkstack/cache-utils";
import type { OnCallDirectory } from "./on-call";

const objectTypeOf = (kind: "system" | "group"): string =>
  kind === "system" ? catalogResourceTypes.system : catalogResourceTypes.group;

type AuthClient = InferClient<typeof AuthApi>;
type CatalogClient = InferClient<typeof CatalogApi>;

const NAME_TTL_MS = 60_000;

/**
 * The on-call plugin's view of catalog and auth, over their service clients.
 * Display names are cached on the shared platform cache for a minute (a name
 * is not worth a call per read, and a stale name is harmless); everything that
 * decides WHO is on call is read fresh.
 */
export function createOnCallDirectory({
  auth,
  catalog,
  cache,
}: {
  auth: AuthClient;
  catalog: CatalogClient;
  cache: CachedScope;
}): OnCallDirectory {
  return {
    userNames: async ({ ids }) => {
      const names = await cache.wrapMany({
        ids,
        keyFor: (id) => `user-name:${id}`,
        loader: async (userId) => {
          const user = await auth.getUserById({ userId });
          return user ? (user.name ?? user.email) : null;
        },
        ttlMs: NAME_TTL_MS,
      });
      return new Map(ids.map((id, index) => [id, names[index] ?? null]));
    },

    groupIdsOfSystem: async ({ systemId }) => {
      const groups = await catalog.listSystemGroups({ systemId });
      return groups.map((g) => g.id);
    },

    ownerTeamIds: async ({ kind, ids }) => {
      if (ids.length === 0) return new Map();
      const { owners } = await auth.getObjectOwners({
        objectType: objectTypeOf(kind),
        objectIds: ids,
        // The owning team, else an editor team (same rule as Home's owner label).
        fallbackToEditors: true,
      });
      return new Map(owners.map((o) => [o.objectId, o.teamId]));
    },

    teamMembers: async ({ teamIds }) => {
      const entries = await Promise.all(
        teamIds.map(async (teamId) => {
          const team = await auth.getTeam({ teamId });
          return [teamId, team ? team.members.map((m) => m.id) : []] as const;
        }),
      );
      return new Map(entries);
    },

    systemNames: async ({ ids }) => {
      if (ids.length === 0) return new Map();
      const wanted = new Set(ids);
      const { systems } = await catalog.listSystems({});
      return new Map(
        systems.filter((s) => wanted.has(s.id)).map((s) => [s.id, s.name]),
      );
    },

    groupMembership: async () => {
      const groups = await catalog.listGroups({});
      return new Map(groups.map((g) => [g.id, g.systemIds]));
    },

    systemIdsOfTeams: async ({ teamIds }) => {
      if (teamIds.length === 0) return [];
      const { objectIds } = await auth.listObjectsForTeams({
        objectType: catalogResourceTypes.system,
        teamIds,
        relations: ["owner", "editor"],
      });
      return objectIds;
    },

    targetName: async ({ kind, id }) => {
      return cache.wrap({
        key: `target-name:${kind}:${id}`,
        loader: async () => {
          if (kind === "system") {
            const system = await catalog.getSystem({ systemId: id });
            return system?.name ?? null;
          }
          if (kind === "group") {
            const groups = await catalog.listGroups({});
            return groups.find((g) => g.id === id)?.name ?? null;
          }
          const team = await auth.getTeam({ teamId: id });
          return team?.name ?? null;
        },
        ttlMs: NAME_TTL_MS,
      });
    },
  };
}
