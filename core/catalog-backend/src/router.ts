import { ORPCError } from "@orpc/server";
import {
  readScopeOf,
  type RpcContext,
  implementContract,
  notFound,
  resolvePatchField,
} from "@checkstack/backend-api";
import {
  catalogContract,
  type SystemContact,
  scopeEnvironmentFieldsForCaller } from "@checkstack/catalog-common";
import { type SignalService } from "@checkstack/signal-common";
import { deleteMany } from "./services/bulk-delete";
import { EntityService } from "./services/entity-service";
import {
  CatalogNameConflictError,
  CatalogNotFoundError,
  createCatalogWriteService,
  type CatalogWriteService,
} from "./services/catalog-writes";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type * as schema from "./schema";
import { NotificationApi } from "@checkstack/notification-common";
import { AuthApi } from "@checkstack/auth-common";
import { filterIdsByReadScope, type InferClient } from "@checkstack/common";
import type { CatalogCache } from "./cache";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type {
  CatalogGroupState,
  CatalogSystemState,
} from "./catalog-entity";
import {
  canReadGroup,
  scopeGroupsForCaller,
} from "./group-visibility";
import {
  createSystemHubService,
  type SystemHubPlatformClients,
  type SystemHubService,
} from "./system-hub/hub-service";
import { resolveSystemEnvironmentNames } from "./system-hub/environment-names";

/**
 * Creates the catalog router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */
const os = implementContract(catalogContract);

export interface CatalogRouterDeps {
  database: SafeDatabase<typeof schema>;
  notificationClient: InferClient<typeof NotificationApi>;
  authClient: InferClient<typeof AuthApi>;
  pluginId: string;
  cache: CatalogCache;
  logger: Logger;
  /**
   * Broadcasts the `catalog.changed` realtime signal so EVERY client's
   * `[[catalog]]` react-query cache auto-invalidates after a mutation - the only
   * way an out-of-band write (AI assistant, GitOps, another pod/user) reaches an
   * already-open catalog/system page. Optional so existing tests can omit it.
   */
  signalService?: SignalService;
  /** Resolvers for the reactive catalog entities (§10.4). Undefined in tests. */
  getSystemEntity?: () => EntityHandle<CatalogSystemState> | undefined;
  getGroupEntity?: () => EntityHandle<CatalogGroupState> | undefined;
  /**
   * The shared catalog write service (the same instance the GitOps kinds
   * use). When omitted (tests), one is built from the deps above.
   */
  catalogWrites?: CatalogWriteService;
  /**
   * System hub fan-out (situation + activity). Optional so existing tests can
   * omit it; without it the hub reads return only catalog's own facts.
   */
  systemHub?: SystemHubService;
  /** Platform clients bound to the CALLER (see `system-hub/caller-clients`). */
  platformClientsFor?: (
    context: Pick<RpcContext, "user" | "requestHeaders">,
  ) => SystemHubPlatformClients;
}

/** Map the write service's domain errors to RPC errors. */
const rethrowAsRpcError = (error: unknown): never => {
  if (error instanceof CatalogNameConflictError) {
    throw new ORPCError("CONFLICT", { message: error.message });
  }
  if (error instanceof CatalogNotFoundError) {
    throw notFound({ what: error.entity });
  }
  throw error;
};

/** Platform clients for tests / a missing wiring: every read is "failed". */
const unavailablePlatformClients: SystemHubPlatformClients = {
  statusPages: {
    listSystemReferences: () =>
      Promise.reject(new Error("status pages unavailable")),
  },
  automations: {
    listRunsForSystem: () =>
      Promise.reject(new Error("automation runs unavailable")),
  },
  gitops: {
    listProvenanceEvents: () =>
      Promise.reject(new Error("gitops history unavailable")),
  },
  triage: {
    getIssues: () => Promise.reject(new Error("triage unavailable")),
  },
};

export const createCatalogRouter = ({
  database,
  notificationClient,
  authClient,
  pluginId: _pluginId,
  cache,
  logger,
  signalService,
  getSystemEntity,
  getGroupEntity,
  catalogWrites,
  systemHub,
  platformClientsFor,
}: CatalogRouterDeps) => {
  const entityService = new EntityService(database);
  const hub =
    systemHub ??
    createSystemHubService({
      listContributors: () => [],
      resolveEnvironmentNames: (systemId) =>
        resolveSystemEnvironmentNames({ entityService, systemId }),
    });
  const clientsFor = platformClientsFor ?? (() => unavailablePlatformClients);

  // Every catalog write (and its side effects) lives in the shared write
  // service, which the GitOps kinds call too. Only caller-specific bits
  // (team ownership, group read checks, ORPCError mapping) stay here.
  const writes =
    catalogWrites ??
    createCatalogWriteService({
      store: entityService,
      authClient,
      notificationClient,
      cache,
      logger,
      signalService,
      getSystemEntity,
      getGroupEntity,
    });


  // Implement each contract method
  const getEntities = os.getEntities.handler(async ({ context }) => {
    // Systems + groups (with memberships) read under ONE scoped transaction
    // instead of getSystems() + getGroups() issuing 3 standalone scoped
    // queries back-to-back. Output shape is unchanged.
    const topology = await cache.wrapEntities(async () =>
      entityService.getEntitiesTopology(),
    );
    // `systems` is narrowed to the caller's read scope; group memberships
    // must not disclose the ids of systems the caller cannot read either.
    const scope = readScopeOf({ context });
    const systemIds = new Set(
      filterIdsByReadScope({
        scope,
        ids: topology.systems.map((system) => system.id),
      }),
    );
    return {
      ...topology,
      systems: topology.systems.filter((system) => systemIds.has(system.id)),
      groups: await scopeGroupsForCaller({
        user: context.user,
        auth: context.auth,
        groups: topology.groups,
      }),
    };
  });

  const listSystems = os.listSystems.handler(async ({ input, context }) => {
    const { query, limit } = input ?? {};
    const scope = readScopeOf({ context });
    // Unfiltered fast path: the caller-independent cached list (the dashboard
    // hot path), narrowed to the caller's read scope. Existing callers send no
    // input and land here unchanged.
    if (!query?.trim() && limit === undefined) {
      const cached = await cache.wrapSystems(async () => {
        const systems = await entityService.getSystems();
        return {
          systems,
        };
      });
      const readable = new Set(
        filterIdsByReadScope({
          scope,
          ids: cached.systems.map((system) => system.id),
        }),
      );
      return { systems: cached.systems.filter((s) => readable.has(s.id)) };
    }
    // Name search / cap: the name match AND the read scope run in SQL (ordered
    // by name), so `limit` is applied to readable rows only and unreadable rows
    // can never consume it.
    const systems = await entityService.getSystems({
      query,
      ordered: true,
      scope,
      limit,
    });
    return { systems };
  });

  const getSystem = os.getSystem.handler(async ({ input }) =>
    cache.wrapSystem(input.systemId, async () => {
      const system = await entityService.getSystem(input.systemId);
      if (!system) {
        // oRPC contract uses .nullable() which requires null
         
        return null;
      }
      return system;
    }),
  );

  /** NOT_FOUND for an unknown system (a global reader passes `idParam`). */
  const assertSystemExists = async (systemId: string) => {
    const system = await cache.wrapSystem(systemId, async () =>
      entityService.getSystem(systemId),
    );
    if (!system) {
      throw notFound({ what: "System", id: systemId });
    }
  };

  const getSystemSituation = os.getSystemSituation.handler(
    async ({ input, context }) => {
      await assertSystemExists(input.systemId);
      return hub.readSituation({
        systemId: input.systemId,
        environmentId: input.environmentId ?? null,
        user: context.user,
        auth: context.auth,
        clients: clientsFor(context),
      });
    },
  );

  const getSystemActivity = os.getSystemActivity.handler(
    async ({ input, context }) => {
      await assertSystemExists(input.systemId);
      return hub.readActivity({
        systemId: input.systemId,
        limit: input.limit,
        before: input.before,
        user: context.user,
        auth: context.auth,
        clients: clientsFor(context),
      });
    },
  );

  const listGroups = os.listGroups.handler(async ({ input, context }) => {
    const { query, limit } = input ?? {};
    const groups =
      query?.trim() || limit !== undefined
        ? // Name search / cap in SQL (groups are a shared facet, no per-caller
          // row filtering, so a SQL limit cannot hide readable rows).
          await entityService.getGroups({ query, limit })
        : await cache.wrapGroups(async () => entityService.getGroups());
    // Groups stay a shared browse facet, but member ids of systems the
    // caller cannot read are stripped (after the caller-independent cache).
    return scopeGroupsForCaller({
      user: context.user,
      auth: context.auth,
      groups,
    });
  });

  const listSystemGroups = os.listSystemGroups.handler(
    async ({ input, context }) => {
      // Fetch all groups (cache-warm), then filter to those that contain
      // the system. This is cheaper than a per-system join because
      // `getGroups()` already produces the full populated list and is
      // cached topology-wide; per-system mutations invalidate this cache
      // alongside everything else.
      const groups = await entityService.getGroups();
      const filtered = groups.filter((group) =>
        group.systemIds?.includes(input.systemId),
      );
      return scopeGroupsForCaller({
        user: context.user,
        auth: context.auth,
        groups: filtered,
      });
    },
  );

  const createSystem = os.createSystem.handler(async ({ input, context }) => {
    // Destructure out `teamId` - it is consumed exclusively by the
    // autoAuthMiddleware's create-mode pre/post hooks (ownership grant) and
    // must NOT reach the service layer or the DB insert (the `systems` table
    // has no `teamId` column).
    const { teamId: _teamId, ...systemInput } = input;
    return writes
      .createSystem({ data: systemInput, emitHook: context.emitHook })
      .catch(rethrowAsRpcError);
  });

  const updateSystem = os.updateSystem.handler(async ({ input, context }) => {
    // Partial update: `undefined` leaves a field unchanged, `null` clears it
    // (description -> NULL, metadata -> the empty `{}` the column defaults to).
    const cleanData: Partial<{
      name: string;
      description: string | null;
      metadata: Record<string, unknown>;
    }> = {};
    if (input.data.name !== undefined) {
      cleanData.name = input.data.name;
    }
    const description = resolvePatchField({
      value: input.data.description,
      cleared: null,
    });
    if (description !== undefined) cleanData.description = description;
    const metadata = resolvePatchField({
      value: input.data.metadata,
      cleared: {},
    });
    if (metadata !== undefined) cleanData.metadata = metadata;
    return writes
      .updateSystem({
        id: input.id,
        data: cleanData,
        emitHook: context.emitHook,
      })
      .catch(rethrowAsRpcError);
  });

  const deleteSystem = os.deleteSystem.handler(async ({ input, context }) => {
    await writes.deleteSystem({ id: input.id, emitHook: context.emitHook });
    return { success: true };
  });

  const bulkDeleteSystems = os.bulkDeleteSystems.handler(({ input, context }) =>
    deleteMany({
      ids: input.ids,
      partition: context.bulkAccess?.ids,
      kind: "System",
      lock: context.gitopsLock,
      deleteOne: (id) => writes.deleteSystem({ id, emitHook: context.emitHook }),
      logger,
    }),
  );

  const createGroup = os.createGroup.handler(async ({ input, context }) =>
    writes.createGroup({
      data: { name: input.name, metadata: input.metadata },
      emitHook: context.emitHook,
    }),
  );

  const updateGroup = os.updateGroup.handler(async ({ input, context }) =>
    writes
      .updateGroup({
        id: input.id,
        emitHook: context.emitHook,
        // `null` clears the metadata, `undefined` leaves it unchanged.
        data: {
          ...input.data,
          metadata: resolvePatchField({
            value: input.data.metadata,
            cleared: {},
          }),
        },
      })
      .catch(rethrowAsRpcError),
  );

  const deleteGroup = os.deleteGroup.handler(async ({ input, context }) => {
    await writes.deleteGroup({ id: input.id, emitHook: context.emitHook });
    return { success: true };
  });

  const bulkDeleteGroups = os.bulkDeleteGroups.handler(({ input, context }) =>
    deleteMany({
      ids: input.ids,
      partition: context.bulkAccess?.ids,
      kind: "Group",
      lock: context.gitopsLock,
      deleteOne: (id) => writes.deleteGroup({ id, emitHook: context.emitHook }),
      logger,
    }),
  );

  const reorderGroups = os.reorderGroups.handler(async ({ input, context }) => {
    await writes.reorderGroups({
      orderedIds: input.orderedIds,
      emitHook: context.emitHook,
    });
    return { success: true };
  });

  const addSystemToGroup = os.addSystemToGroup.handler(
    async ({ input, context }) => {
      // MANAGE on the system is enforced by the contract; the caller must also
      // be able to READ the target group (team-private groups stay private).
      if (
        !(await canReadGroup({
          user: context.user,
          auth: context.auth,
          groupId: input.groupId,
        }))
      ) {
        throw notFound({ what: "Group" });
      }
      await writes.addSystemToGroup({ ...input, emitHook: context.emitHook });
      return { success: true };
    },
  );

  const removeSystemFromGroup = os.removeSystemFromGroup.handler(
    async ({ input, context }) => {
      await writes.removeSystemFromGroup({
        ...input,
        emitHook: context.emitHook,
      });
      return { success: true };
    },
  );

  // System Contacts handlers
  const listSystemContacts = os.listSystemContacts.handler(async ({ input }) =>
    cache.wrapContacts(input.systemId, async () => {
      const rawContacts = await entityService.getContactsForSystem(
        input.systemId,
      );

      // Resolve user profiles for user-type contacts
      const enrichedContacts: SystemContact[] = await Promise.all(
      rawContacts.map(async (contact) => {
        if (contact.type === "user" && contact.userId) {
          // Resolve user profile via auth service
          const user = await authClient.getUserById({ userId: contact.userId });
          return {
            id: contact.id,
            systemId: contact.systemId,
            type: "user" as const,
            userId: contact.userId,
            label: contact.label,
            userName: user?.name ?? undefined,
            userEmail: user?.email ?? undefined,
            createdAt: contact.createdAt,
          };
        }
        // Mailbox contact
        return {
          id: contact.id,
          systemId: contact.systemId,
          type: "mailbox" as const,
          email: contact.email ?? "",
          label: contact.label,
          createdAt: contact.createdAt,
        };
      }),
    );

      return enrichedContacts;
    }),
  );

  const addSystemContact = os.addSystemContact.handler(async ({ input }) => {
    // Validate input based on type
    if (input.type === "user" && !input.userId) {
      throw new ORPCError("BAD_REQUEST", {
        message: "userId is required for user-type contacts",
      });
    }
    if (input.type === "mailbox" && !input.email) {
      throw new ORPCError("BAD_REQUEST", {
        message: "email is required for mailbox-type contacts",
      });
    }

    const result = await entityService.addContact({
      systemId: input.systemId,
      type: input.type,
      userId: input.type === "user" ? input.userId : undefined,
      email: input.type === "mailbox" ? input.email : undefined,
      label: input.label,
    });

    await cache.invalidateContacts(input.systemId);

    // Return the enriched contact
    if (result.type === "user" && result.userId) {
      const user = await authClient.getUserById({ userId: result.userId });
      return {
        id: result.id,
        systemId: result.systemId,
        type: "user" as const,
        userId: result.userId,
        label: result.label,
        userName: user?.name ?? undefined,
        userEmail: user?.email ?? undefined,
        createdAt: result.createdAt,
      };
    }

    return {
      id: result.id,
      systemId: result.systemId,
      type: "mailbox" as const,
      email: result.email ?? "",
      label: result.label,
      createdAt: result.createdAt,
    };
  });

  const removeSystemContact = os.removeSystemContact.handler(
    async ({ input }) => {
      // Delete is scoped to both the contact id AND its parent systemId so a
      // manager of `systemId` cannot delete a contact belonging to a different
      // system (the instanceAccess check only proved manage on `systemId`).
      const removed = await entityService.removeContact({
        contactId: input.id,
        systemId: input.systemId,
      });
      if (removed) {
        await cache.invalidateContacts(input.systemId);
      }
      return { success: !!removed };
    },
  );

  // System Links handlers (free-form links attached to a system)
  const listSystemLinks = os.listSystemLinks.handler(async ({ input }) =>
    cache.wrapLinks(input.systemId, async () =>
      entityService.getLinksForSystem(input.systemId),
    ),
  );

  const addSystemLink = os.addSystemLink.handler(async ({ input }) => {
    const result = await entityService.addLink({
      systemId: input.systemId,
      label: input.label,
      url: input.url,
    });
    await cache.invalidateLinks(input.systemId);
    return result;
  });

  const updateSystemLink = os.updateSystemLink.handler(async ({ input }) => {
    // Scoped to both the link id AND its parent systemId so a manager of
    // `systemId` cannot edit a link belonging to a different system.
    const updated = await entityService.updateLink({
      linkId: input.id,
      systemId: input.systemId,
      label: input.label,
      url: input.url,
    });
    if (!updated) {
      throw notFound({ what: "Link" });
    }
    await cache.invalidateLinks(input.systemId);
    return updated;
  });

  const removeSystemLink = os.removeSystemLink.handler(async ({ input }) => {
    // Scoped to both the link id AND its parent systemId so a manager of
    // `systemId` cannot delete a link belonging to a different system.
    const removed = await entityService.removeLink({
      linkId: input.id,
      systemId: input.systemId,
    });
    if (removed) {
      await cache.invalidateLinks(input.systemId);
    }
    return { success: !!removed };
  });

  /**
   * Get the catalog group IDs that contain a specific system.
   * Used by the dependency plugin for batched notification deduplication.
   */
  // ── Environments ──────────────────────────────────────────────────────
  // Instance-wide catalog primitive. The drizzle `metadata` column is typed at
  // the schema (`.$type<Record<string, unknown>>()`), so the row already
  // satisfies the contract output and flows through without a cast.
  //
  // Environments are a public browse facet, but their key/value FIELDS are
  // readable only by callers who could attach a system to them (they manage
  // any system) or may edit them - see `decideEnvironmentFieldsScope`
  // (catalog-common, pinned by environment-fields-access.test.ts). Every
  // user-facing environment read goes through `scopeEnvironmentFieldsForCaller`.
  const listEnvironments = os.listEnvironments.handler(
    async ({ input, context }) => {
      const { query, limit } = input ?? {};
      const environments = await entityService.getEnvironments({
        query,
        limit,
      });
      return scopeEnvironmentFieldsForCaller({
        user: context.user,
        auth: context.auth,
        environments,
      });
    },
  );

  const getEnvironment = os.getEnvironment.handler(
    async ({ input, context }) => {
      const environment = await entityService.getEnvironment(
        input.environmentId,
      );
      if (!environment) return null;
      const [scoped] = await scopeEnvironmentFieldsForCaller({
        user: context.user,
        auth: context.auth,
        environments: [environment],
      });
      return scoped ?? null;
    },
  );

  const createEnvironment = os.createEnvironment.handler(async ({ input, context }) => {
    // Strip `teamId` - consumed by the create-mode middleware (ownership grant),
    // never reaches the service layer (the `environments` table has no teamId).
    const { teamId: _teamId, ...environmentInput } = input;
    return writes.createEnvironment({
      data: environmentInput,
      emitHook: context.emitHook,
    });
  });

  const updateEnvironment = os.updateEnvironment.handler(async ({ input, context }) => {
    // Partial update: `undefined` leaves a field unchanged, `null` clears it
    // (description -> NULL, metadata -> the empty `{}` the column defaults to).
    const cleanData: Partial<{
      name: string;
      description: string | null;
      metadata: Record<string, unknown>;
    }> = {};
    if (input.data.name !== undefined) cleanData.name = input.data.name;
    const description = resolvePatchField({
      value: input.data.description,
      cleared: null,
    });
    if (description !== undefined) cleanData.description = description;
    const metadata = resolvePatchField({
      value: input.data.metadata,
      cleared: {},
    });
    if (metadata !== undefined) cleanData.metadata = metadata;
    return writes
      .updateEnvironment({
        id: input.environmentId,
        data: cleanData,
        emitHook: context.emitHook,
      })
      .catch(rethrowAsRpcError);
  });

  const deleteEnvironment = os.deleteEnvironment.handler(
    async ({ input, context }) => {
      await writes.deleteEnvironment({
        id: input.environmentId,
        emitHook: context.emitHook,
      });
      return { success: true };
    },
  );

  const bulkDeleteEnvironments = os.bulkDeleteEnvironments.handler(({ input, context }) =>
    deleteMany({
      ids: input.ids,
      partition: context.bulkAccess?.ids,
      kind: "Environment",
      lock: context.gitopsLock,
      deleteOne: (id) => writes.deleteEnvironment({ id, emitHook: context.emitHook }),
      logger,
    }),
  );

  // Org-wide setting: authorized by the GLOBAL environment-manage rule only
  // (contract declares `instanceAccess: { global: true }`). Not GitOps-locked:
  // the default flag is an org preference, not part of an environment's
  // declarative definition, so it can be set on a GitOps-managed environment.
  const setDefaultEnvironment = os.setDefaultEnvironment.handler(
    async ({ input, context }) => {
      const result = await writes.setDefaultEnvironment({
        environmentId: input.environmentId,
        emitHook: context.emitHook,
      });
      if (!result.found) {
        throw notFound({ what: "Environment" });
      }
      return { defaultEnvironmentId: result.defaultEnvironmentId };
    },
  );

  const setSystemEnvironments = os.setSystemEnvironments.handler(
    async ({ input, context }) => {
      await writes.setSystemEnvironments({
        systemId: input.systemId,
        environmentIds: input.environmentIds,
        emitHook: context.emitHook,
      });
      return { success: true };
    },
  );

  const changeSystemEnvironments = os.changeSystemEnvironments.handler(
    async ({ input, context }) => {
      await writes.changeSystemEnvironments({
        ...input,
        emitHook: context.emitHook,
      });
      return { success: true };
    },
  );

  const listSystemEnvironments = os.listSystemEnvironments.handler(
    async ({ input, context }) => {
      // Memberships + environment records under ONE scoped transaction.
      const environments =
        await entityService.getEnvironmentsForSystemPopulated(input.systemId);
      // A system READER is not necessarily an attacher: same fields rule.
      return scopeEnvironmentFieldsForCaller({
        user: context.user,
        auth: context.auth,
        environments,
      });
    },
  );

  // Service-grade cross-plugin reads (healthcheck fan-out resolution).
  const resolveSystemEnvironments = os.resolveSystemEnvironments.handler(
    async ({ input }) => {
      return entityService.getEnvironmentsForSystemPopulated(input.systemId);
    },
  );

  const resolveEnvironments = os.resolveEnvironments.handler(
    async ({ input }) => {
      const environments = await entityService.getEnvironmentsByIds(
        input.environmentIds,
      );
      return environments;
    },
  );

  // Build and return the router
  return os.router({
    getEntities,
    listSystems,
    getSystem,
    getSystemSituation,
    getSystemActivity,
    listGroups,
    listSystemGroups,
    createSystem,
    updateSystem,
    deleteSystem,
    bulkDeleteSystems,
    listSystemContacts,
    addSystemContact,
    removeSystemContact,
    listSystemLinks,
    addSystemLink,
    updateSystemLink,
    removeSystemLink,
    createGroup,
    updateGroup,
    deleteGroup,
    bulkDeleteGroups,
    reorderGroups,
    addSystemToGroup,
    removeSystemFromGroup,
    listEnvironments,
    getEnvironment,
    createEnvironment,
    updateEnvironment,
    deleteEnvironment,
    bulkDeleteEnvironments,
    setDefaultEnvironment,
    setSystemEnvironments,
    changeSystemEnvironments,
    listSystemEnvironments,
    resolveSystemEnvironments,
    resolveEnvironments,
  });
};

