/**
 * Automation target providers: the catalog contributes all four target
 * dimensions (`systems`, `groups`, `environments`, `teams`) to
 * automation-backend's `automationTargetProviderExtensionPoint`, so outcome
 * triggers and conditions ("System becomes unhealthy" for group Payments) can
 * resolve a target to systems. automation-backend imports no catalog package;
 * catalog (the more specific plugin) contributes.
 *
 * Two kinds of read, deliberately separate:
 *
 * - STRUCTURE (`resolveSystems`, `containsSystem`) ignores visibility: which
 *   systems a group / environment / team selects. Set-based queries on the
 *   catalog tables (one query per call, indexed: `systems_groups_group_idx`,
 *   `systems_environments_environment_idx`, the join tables' primary keys) and,
 *   for teams, auth's relation-tuple index through the trusted S2S client.
 * - VISIBILITY (`search`, `describe`, `assertReadable`, `filterReadable`) goes
 *   through the reader's RPC client, i.e. re-enters the catalog / auth routers
 *   AS the user (save time) or the run-as application (run time), so the very
 *   same access rules, team grants and read scopes apply. Nothing is cached
 *   here: every answer comes from shared storage (or the platform's shared
 *   cache behind the read procedures), so it is the same on every pod.
 *
 * `assertReadable` reports only ids that EXIST but the reader cannot read;
 * unknown ids are reported once, by the resolver, from `resolveSystems`.
 */
import { and, eq, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { AutomationTargetProvider } from "@checkstack/automation-backend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  CatalogApi,
  catalogResourceTypes,
  listUnreadableCatalogResources,
} from "@checkstack/catalog-common";
import type { TargetOption } from "@checkstack/automation-common";
import * as schema from "./schema";

/** A team's systems: those it holds one of these roles on (viewer excluded). */
export const TEAM_TARGET_RELATIONS = ["owner", "editor"] as const;

const unique = (ids: ReadonlyArray<string>): string[] => [...new Set(ids)];

// ─── Structure store ─────────────────────────────────────────────────────

/** Set-based structural reads over the catalog tables (no visibility). */
export interface CatalogTargetStore {
  /** The ids among `ids` that exist, per table. */
  existingIds(input: {
    table: "systems" | "groups" | "environments";
    ids: ReadonlyArray<string>;
  }): Promise<string[]>;
  /** Member systems of the groups (`systems_groups`, by group). */
  systemsInGroups(input: { groupIds: ReadonlyArray<string> }): Promise<string[]>;
  /** Systems linked to the environments (`systems_environments`, by env). */
  systemsInEnvironments(input: {
    environmentIds: ReadonlyArray<string>;
  }): Promise<string[]>;
  /** The groups among `groupIds` that contain `systemId`. */
  groupsContainingSystem(input: {
    systemId: string;
    groupIds: ReadonlyArray<string>;
  }): Promise<string[]>;
  /** Whether any of the environments is linked to `systemId`. */
  environmentsContainSystem(input: {
    systemId: string;
    environmentIds: ReadonlyArray<string>;
  }): Promise<boolean>;
}

export function createCatalogTargetStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): CatalogTargetStore {
  return {
    existingIds: async ({ table, ids }) => {
      if (ids.length === 0) return [];
      const wanted = unique(ids);
      const rows = await (() => {
        switch (table) {
          case "systems": {
            return db
              .select({ id: schema.systems.id })
              .from(schema.systems)
              .where(inArray(schema.systems.id, wanted));
          }
          case "groups": {
            return db
              .select({ id: schema.groups.id })
              .from(schema.groups)
              .where(inArray(schema.groups.id, wanted));
          }
          case "environments": {
            return db
              .select({ id: schema.environments.id })
              .from(schema.environments)
              .where(inArray(schema.environments.id, wanted));
          }
        }
      })();
      return rows.map((row) => row.id);
    },
    systemsInGroups: async ({ groupIds }) => {
      if (groupIds.length === 0) return [];
      const rows = await db
        .selectDistinct({ systemId: schema.systemsGroups.systemId })
        .from(schema.systemsGroups)
        .where(inArray(schema.systemsGroups.groupId, unique(groupIds)));
      return rows.map((row) => row.systemId);
    },
    systemsInEnvironments: async ({ environmentIds }) => {
      if (environmentIds.length === 0) return [];
      const rows = await db
        .selectDistinct({ systemId: schema.systemsEnvironments.systemId })
        .from(schema.systemsEnvironments)
        .where(
          inArray(
            schema.systemsEnvironments.environmentId,
            unique(environmentIds),
          ),
        );
      return rows.map((row) => row.systemId);
    },
    groupsContainingSystem: async ({ systemId, groupIds }) => {
      if (groupIds.length === 0) return [];
      const rows = await db
        .select({ groupId: schema.systemsGroups.groupId })
        .from(schema.systemsGroups)
        .where(
          and(
            eq(schema.systemsGroups.systemId, systemId),
            inArray(schema.systemsGroups.groupId, unique(groupIds)),
          ),
        );
      return rows.map((row) => row.groupId);
    },
    environmentsContainSystem: async ({ systemId, environmentIds }) => {
      if (environmentIds.length === 0) return false;
      const rows = await db
        .select({ environmentId: schema.systemsEnvironments.environmentId })
        .from(schema.systemsEnvironments)
        .where(
          and(
            eq(schema.systemsEnvironments.systemId, systemId),
            inArray(
              schema.systemsEnvironments.environmentId,
              unique(environmentIds),
            ),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },
  };
}

// ─── Trusted auth reads (teams) ──────────────────────────────────────────

/** The slice of auth's trusted S2S client the teams provider needs. */
export interface TargetAuthClient {
  /** As a service: every team. */
  getTeams(): Promise<Array<{ id: string; name: string }>>;
  listObjectsForTeams(input: {
    objectType: string;
    teamIds: string[];
    relations: Array<(typeof TEAM_TARGET_RELATIONS)[number]>;
  }): Promise<{ objectIds: string[] }>;
}

// ─── Helpers ─────────────────────────────────────────────────────────────

/** A read the reader holds no rule for yields nothing; other errors throw. */
async function orNothing<T>(read: Promise<T>, nothing: T): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ORPCError && error.code === "FORBIDDEN") {
      return nothing;
    }
    throw error;
  }
}

function optionsOf(
  rows: ReadonlyArray<{ id: string; name: string }>,
): TargetOption[] {
  return rows.map((row) => ({ id: row.id, name: row.name }));
}

/** Filter by name (case-insensitive substring) and cap, in memory. */
function matchByName<T extends { name: string }>({
  rows,
  query,
  limit,
}: {
  rows: ReadonlyArray<T>;
  query: string;
  limit: number;
}): T[] {
  const needle = query.trim().toLowerCase();
  return rows
    .filter((row) => needle === "" || row.name.toLowerCase().includes(needle))
    .slice(0, limit);
}

function inIds<T extends { id: string }>(
  rows: ReadonlyArray<T>,
  ids: ReadonlyArray<string>,
): T[] {
  const wanted = new Set(ids);
  return rows.filter((row) => wanted.has(row.id));
}

/** `ids` minus those the store says do not exist, keeping order. */
async function knownIds({
  store,
  table,
  ids,
}: {
  store: CatalogTargetStore;
  table: "systems" | "groups" | "environments";
  ids: ReadonlyArray<string>;
}): Promise<string[]> {
  const existing = new Set(await store.existingIds({ table, ids }));
  return ids.filter((id) => existing.has(id));
}

function uniqueList(ids: Iterable<string>): string[] {
  return [...new Set(ids)];
}

// ─── Providers ───────────────────────────────────────────────────────────

export function createSystemsTargetProvider({
  store,
}: {
  store: CatalogTargetStore;
}): AutomationTargetProvider {
  /** The systems among `ids` the reader can read (one read-scoped list). */
  const readableIds = async ({
    ids,
    reader,
  }: Parameters<AutomationTargetProvider["filterReadable"]>[0]) => {
    if (ids.length === 0) return [];
    const unreadable = await listUnreadableCatalogResources({
      client: reader.rpcClient.forPlugin(CatalogApi),
      systemIds: ids,
    });
    const hidden = new Set(unreadable.systemIds);
    return uniqueList(ids.filter((id) => !hidden.has(id)));
  };

  return {
    dimension: "systems",
    label: "Systems",
    search: async ({ query, limit, reader }) => {
      const catalog = reader.rpcClient.forPlugin(CatalogApi);
      const { systems } = await orNothing(
        catalog.listSystems({
          ...(query.trim() ? { query: query.trim() } : {}),
          limit,
        }),
        { systems: [] },
      );
      return optionsOf(systems);
    },
    describe: async ({ ids, reader }) => {
      if (ids.length === 0) return [];
      const catalog = reader.rpcClient.forPlugin(CatalogApi);
      const { systems } = await orNothing(catalog.listSystems(), {
        systems: [],
      });
      return optionsOf(inIds(systems, ids));
    },
    resolveSystems: async ({ ids }) => {
      const known = new Set(await store.existingIds({ table: "systems", ids }));
      return {
        systemIds: uniqueList(ids.filter((id) => known.has(id))),
        unknownIds: uniqueList(ids.filter((id) => !known.has(id))),
      };
    },
    containsSystem: async ({ ids, systemId }) => ids.includes(systemId),
    assertReadable: async ({ ids, reader }) => {
      const known = await knownIds({ store, table: "systems", ids });
      const readable = new Set(await readableIds({ ids: known, reader }));
      return { unreadableIds: uniqueList(known.filter((id) => !readable.has(id))) };
    },
    filterReadable: readableIds,
  };
}

export function createGroupsTargetProvider({
  store,
}: {
  store: CatalogTargetStore;
}): AutomationTargetProvider {
  /** Groups the reader can see (a shared facet; FORBIDDEN = none). */
  const visibleGroups = async (
    reader: Parameters<AutomationTargetProvider["search"]>[0]["reader"],
    filter?: { query: string; limit: number },
  ) => {
    const catalog = reader.rpcClient.forPlugin(CatalogApi);
    return orNothing(
      catalog.listGroups(
        filter
          ? {
              ...(filter.query.trim() ? { query: filter.query.trim() } : {}),
              limit: filter.limit,
            }
          : undefined,
      ),
      [],
    );
  };

  return {
    dimension: "groups",
    label: "Groups",
    search: async ({ query, limit, reader }) =>
      optionsOf(await visibleGroups(reader, { query, limit })),
    describe: async ({ ids, reader }) => {
      if (ids.length === 0) return [];
      return optionsOf(inIds(await visibleGroups(reader), ids));
    },
    resolveSystems: async ({ ids }) => {
      const [known, systemIds] = await Promise.all([
        store.existingIds({ table: "groups", ids }),
        store.systemsInGroups({ groupIds: ids }),
      ]);
      const knownSet = new Set(known);
      return {
        systemIds: uniqueList(systemIds),
        unknownIds: uniqueList(ids.filter((id) => !knownSet.has(id))),
      };
    },
    containsSystem: async ({ ids, systemId }) => {
      const holding = await store.groupsContainingSystem({
        systemId,
        groupIds: ids,
      });
      return holding.length > 0;
    },
    // A visible group with members the reader cannot read is NOT fully
    // readable (catalog-common's shared rule): binding an automation to it
    // would act on systems the author cannot see.
    assertReadable: async ({ ids, reader }) => {
      const known = await knownIds({ store, table: "groups", ids });
      if (known.length === 0) return { unreadableIds: [] };
      const unreadable = await listUnreadableCatalogResources({
        client: reader.rpcClient.forPlugin(CatalogApi),
        groupIds: known,
      });
      return { unreadableIds: unreadable.groupIds };
    },
    // Run time: the groups the run-as principal can see. Hidden members are
    // dropped by the resolver's systems filter, they do not hide the group.
    filterReadable: async ({ ids, reader }) => {
      if (ids.length === 0) return [];
      const groups = await visibleGroups(reader);
      const visible = new Set(groups.map((g) => g.id));
      return uniqueList(ids.filter((id) => visible.has(id)));
    },
  };
}

export function createEnvironmentsTargetProvider({
  store,
}: {
  store: CatalogTargetStore;
}): AutomationTargetProvider {
  /** Environments the reader can see (a shared facet; FORBIDDEN = none). */
  const visibleEnvironments = async (
    reader: Parameters<AutomationTargetProvider["search"]>[0]["reader"],
    filter?: { query: string; limit: number },
  ) => {
    const catalog = reader.rpcClient.forPlugin(CatalogApi);
    return orNothing(
      catalog.listEnvironments(
        filter
          ? {
              ...(filter.query.trim() ? { query: filter.query.trim() } : {}),
              limit: filter.limit,
            }
          : undefined,
      ),
      [],
    );
  };
  const visibleIds = async ({
    ids,
    reader,
  }: Parameters<AutomationTargetProvider["filterReadable"]>[0]) => {
    if (ids.length === 0) return [];
    const environments = await visibleEnvironments(reader);
    const visible = new Set(environments.map((environment) => environment.id));
    return uniqueList(ids.filter((id) => visible.has(id)));
  };

  return {
    dimension: "environments",
    label: "Environments",
    search: async ({ query, limit, reader }) =>
      optionsOf(await visibleEnvironments(reader, { query, limit })),
    describe: async ({ ids, reader }) => {
      if (ids.length === 0) return [];
      return optionsOf(inIds(await visibleEnvironments(reader), ids));
    },
    // The systems LINKED to the environments. The resolver treats
    // environments as a scope (alone they select these systems, with other
    // dimensions they intersect); a system linked to no environment is not
    // selected.
    resolveSystems: async ({ ids }) => {
      const [known, systemIds] = await Promise.all([
        store.existingIds({ table: "environments", ids }),
        store.systemsInEnvironments({ environmentIds: ids }),
      ]);
      const knownSet = new Set(known);
      return {
        systemIds: uniqueList(systemIds),
        unknownIds: uniqueList(ids.filter((id) => !knownSet.has(id))),
      };
    },
    containsSystem: ({ ids, systemId }) =>
      store.environmentsContainSystem({ systemId, environmentIds: ids }),
    assertReadable: async ({ ids, reader }) => {
      const known = await knownIds({ store, table: "environments", ids });
      const visible = new Set(await visibleIds({ ids: known, reader }));
      return { unreadableIds: uniqueList(known.filter((id) => !visible.has(id))) };
    },
    filterReadable: visibleIds,
  };
}

export function createTeamsTargetProvider({
  store,
  authClient,
}: {
  store: CatalogTargetStore;
  authClient: TargetAuthClient;
}): AutomationTargetProvider {
  /** Teams the reader can see (all for a teams-read holder, else its own). */
  const visibleTeams = async (
    reader: Parameters<AutomationTargetProvider["search"]>[0]["reader"],
  ) => orNothing(reader.rpcClient.forPlugin(AuthApi).getTeams(), []);

  /**
   * The systems the teams own or edit: direct system grants plus the members
   * of groups the teams own or edit. Two indexed relation-tuple reads (by
   * subject) and one `systems_groups` read.
   */
  const systemsOfTeams = async (teamIds: string[]): Promise<string[]> => {
    if (teamIds.length === 0) return [];
    const relations = [...TEAM_TARGET_RELATIONS];
    const [direct, viaGroups] = await Promise.all([
      authClient.listObjectsForTeams({
        objectType: catalogResourceTypes.system,
        teamIds,
        relations,
      }),
      authClient.listObjectsForTeams({
        objectType: catalogResourceTypes.group,
        teamIds,
        relations,
      }),
    ]);
    const groupMembers = await store.systemsInGroups({
      groupIds: viaGroups.objectIds,
    });
    // Direct grants may name a deleted system (grant rows are opaque ids).
    const systemIds = uniqueList([...direct.objectIds, ...groupMembers]);
    return store.existingIds({ table: "systems", ids: systemIds });
  };

  const visibleIds = async ({
    ids,
    reader,
  }: Parameters<AutomationTargetProvider["filterReadable"]>[0]) => {
    if (ids.length === 0) return [];
    const teams = await visibleTeams(reader);
    const visible = new Set(teams.map((t) => t.id));
    return uniqueList(ids.filter((id) => visible.has(id)));
  };

  /** The ids among `ids` that are existing teams (trusted read). */
  const knownTeamIds = async (ids: ReadonlyArray<string>) => {
    if (ids.length === 0) return [];
    const teams = await authClient.getTeams();
    const existing = new Set(teams.map((t) => t.id));
    return uniqueList(ids.filter((id) => existing.has(id)));
  };

  return {
    dimension: "teams",
    label: "Teams",
    search: async ({ query, limit, reader }) =>
      optionsOf(matchByName({ rows: await visibleTeams(reader), query, limit })),
    describe: async ({ ids, reader }) => {
      if (ids.length === 0) return [];
      return optionsOf(inIds(await visibleTeams(reader), ids));
    },
    resolveSystems: async ({ ids }) => {
      const known = await knownTeamIds(ids);
      const knownSet = new Set(known);
      return {
        systemIds: await systemsOfTeams(known),
        unknownIds: uniqueList(ids.filter((id) => !knownSet.has(id))),
      };
    },
    containsSystem: async ({ ids, systemId }) => {
      if (ids.length === 0) return false;
      const relations = [...TEAM_TARGET_RELATIONS];
      const teamIds = uniqueList(ids);
      const direct = await authClient.listObjectsForTeams({
        objectType: catalogResourceTypes.system,
        teamIds,
        relations,
      });
      if (direct.objectIds.includes(systemId)) return true;
      const viaGroups = await authClient.listObjectsForTeams({
        objectType: catalogResourceTypes.group,
        teamIds,
        relations,
      });
      if (viaGroups.objectIds.length === 0) return false;
      const holding = await store.groupsContainingSystem({
        systemId,
        groupIds: viaGroups.objectIds,
      });
      return holding.length > 0;
    },
    assertReadable: async ({ ids, reader }) => {
      const known = await knownTeamIds(ids);
      const visible = new Set(await visibleIds({ ids: known, reader }));
      return { unreadableIds: known.filter((id) => !visible.has(id)) };
    },
    filterReadable: visibleIds,
  };
}

/** All four catalog target providers, ready to register. */
export function createCatalogTargetProviders({
  store,
  authClient,
}: {
  store: CatalogTargetStore;
  authClient: TargetAuthClient;
}): AutomationTargetProvider[] {
  return [
    createSystemsTargetProvider({ store }),
    createGroupsTargetProvider({ store }),
    createEnvironmentsTargetProvider({ store }),
    createTeamsTargetProvider({ store, authClient }),
  ];
}
