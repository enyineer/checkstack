import {
  createBackendPlugin,
  type EmitHookFn,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { coreServices } from "@checkstack/backend-api";
import { catalogHooks } from "./hooks";
import { and, asc, eq, inArray, ilike, sql } from "drizzle-orm";
import {
  aiGuidanceExtensionPoint,
  aiToolExtensionPoint,
  aiSystemScopeExtensionPoint,
} from "@checkstack/ai-backend";
import { buildCatalogAiTools } from "./ai/register-ai-tools";
import { buildCatalogGuidance } from "./ai/guidance";
import { systemHubExtensionPoint } from "./system-hub/extension-point";
import { createSystemHubRegistry } from "./system-hub/registry";
import { createSystemHubService } from "./system-hub/hub-service";
import { createTriageStatusSource } from "./system-hub/platform-sources";
import { resolveSystemEnvironmentNames } from "./system-hub/environment-names";
import { createCallerPlatformClients } from "./system-hub/caller-clients";
import { subscribeSystemHubChangeHooks } from "./system-hub/change-hooks";
import { createPlatformChangeContributors } from "./system-hub/platform-changes";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationTriggerExtensionPoint,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend";
import {
  CATALOG_GROUP_ENTITY_KIND,
  CATALOG_SYSTEM_ENTITY_KIND,
  CatalogGroupStateSchema,
  CatalogSystemStateSchema,
  catalogGroupChangeToPayload,
  catalogSystemChangeToPayload,
  createCatalogGroupEntityRead,
  createCatalogSystemEntityRead,
  deriveCatalogGroupTriggerEvents,
  deriveCatalogSystemTriggerEvents,
  type CatalogGroupState,
  type CatalogSystemState,
} from "./catalog-entity";
import {
  catalogAccessRules,
  catalogCapabilities,
  catalogAccess,
  pluginMetadata,
  catalogContract,
  catalogConfigureHref,
  catalogSystemTarget,
  catalogGroupTarget,
} from "@checkstack/catalog-common";
import { createCatalogRouter } from "./router";
import { createCatalogCache } from "./cache";
import {
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import { AuthApi } from "@checkstack/auth-common";
import {
  createSystemAccessResolver,
  triageScopeExtensionPoint,
  triageTasksExtensionPoint,
} from "@checkstack/triage-backend";
import { createOnCallTaskSource } from "./triage-on-call";
import {
  createTeamsTriageScope,
  createTriageSystemDirectory,
} from "./triage-scope";
import { authHooks } from "@checkstack/auth-backend";
import {
  qualifyAccessRuleId,
  type InferClient,
  extractErrorMessage,
} from "@checkstack/common";
import { registerSearchProvider } from "@checkstack/command-backend";
import { searchCatalogSystems } from "./system-search";
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend";
import { createCatalogNotificationAccessResolver } from "./notification-access";
import { EntityService } from "./services/entity-service";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import { CHECKSTACK_API_VERSION, entityRefSchema, GitOpsApi } from "@checkstack/gitops-common";
import { z } from "zod";

import {
  catalogTriggers,
  createCatalogActions,
  systemRecordArtifactType,
} from "./automations";

// Database schema is still needed for types in creating the router
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";

export let db: SafeDatabase<typeof schema> | undefined;

// Reactive catalog entity handles (§10.4). Defined in register() via the
// entity extension point; mutate from init()/afterPluginsReady onward.
let systemEntity: EntityHandle<CatalogSystemState> | undefined;

let groupEntity: EntityHandle<CatalogGroupState> | undefined;

// Hook emitter, available from afterPluginsReady on (GitOps deletes run later).
let storedEmitHook: EmitHookFn | undefined;

/** Escape LIKE wildcards so user input matches literally inside an ILIKE pattern. */
const escapeLike = (value: string): string =>
  value.replaceAll("\\", "\\\\").replaceAll("%", String.raw`\%`).replaceAll("_", String.raw`\_`);

// The catalog EntityService is created in init() (it needs the resolved
// database), but the PLUGIN-BACKED entity `read` accessors must be supplied
// at `defineEntity` time in register(). This holder bridges the two: the
// `read` closures resolve the service lazily, and init() sets it before any
// mutation runs (the registry only mutates from init() onward).
let catalogEntityServiceRef: EntityService | undefined;

/**
 * Resolve the catalog EntityService for the PLUGIN-BACKED entity `read`
 * accessors. Throws if invoked before init() has published the service —
 * which never happens in practice, since the registry only reads/mutates
 * from init() onward.
 */
function resolveCatalogEntityService(): EntityService {
  const svc = catalogEntityServiceRef;
  if (!svc) {
    throw new Error(
      "catalog entity read before init: service not yet resolved",
    );
  }
  return svc;
}

// Export hooks for other plugins to subscribe to
export { catalogHooks } from "./hooks";

// System hub: domain plugins contribute their per-system situation + activity.
export {
  systemHubExtensionPoint,
  systemHubChangeHook,
  type SystemHubChangeHook,
  type SystemHubContributor,
  type SystemHubExtensionPoint,
  type SystemHubReadContext,
  type SystemHubResult,
  type SystemHubSourceAccess,
  type SystemHubStatusPart,
  type SystemSituationPart,
} from "./system-hub/extension-point";
export {
  situationRelay,
  withSystemSituationRelay,
  type SituationRelay,
} from "./system-hub/signal-relay";

// Re-export the reactive catalog entity kind ids so cross-plugin consumers
// (incident, dependency, slo) can subscribe via onEntityChanged (§10.4).
export {
  CATALOG_SYSTEM_ENTITY_KIND,
  CATALOG_GROUP_ENTITY_KIND,
  type CatalogSystemState,
  type CatalogGroupState,
} from "./catalog-entity";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Opt-in anonymous usage reporting: contribute bucketed sizes (see
    // usage-reporting-backend). Inert unless an admin opted in.
    const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

    env.registerAccessRules(catalogAccessRules);
    env.registerCapabilities(Object.values(catalogCapabilities));

    // Listeners (triage) told once per cluster when a system is deleted.
    const systemDeletedListeners: Array<
      (args: { systemId: string }) => Promise<void>
    > = [];

    // ─── System hub ────────────────────────────────────────────────────
    // Domain plugins contribute their per-system situation + activity here
    // (buffered behind the extension point, so load order does not matter).
    const systemHubRegistry = createSystemHubRegistry();
    env.registerExtensionPoint(
      systemHubExtensionPoint,
      systemHubRegistry.extensionPoint,
    );

    // ─── Automation Platform: triggers + artifact type ─────────────────
    // Buffered behind the extension point until automation-backend's
    // register() runs. The action factory is wired in afterPluginsReady
    // below — that's where `emitHook` becomes available, which the
    // `update_metadata` action needs in order to fire `systemUpdated`.
    const automationTriggers = env.getExtensionPoint(
      automationTriggerExtensionPoint,
    );
    for (const trigger of catalogTriggers) {
      automationTriggers.registerTrigger(trigger, pluginMetadata);
    }
    env
      .getExtensionPoint(automationArtifactTypeExtensionPoint)
      .registerArtifactType(systemRecordArtifactType, pluginMetadata);

    // ─── Reactive catalog entities (§10.4) ─────────────────────────────
    // PLUGIN-BACKED (Model B): the `systems` / `groups` tables ARE the
    // current-state storage. `read` routes straight to the EntityService's
    // batched authoritative read — no framework `entity_state` row, so no
    // `indexes` (those only apply to store-backed kinds). The `read` closures
    // resolve the service set by init() (mutations only happen from init on).
    const entityPoint = env.getExtensionPoint(entityExtensionPoint);
    systemEntity = entityPoint.defineEntity<CatalogSystemState>({
      kind: CATALOG_SYSTEM_ENTITY_KIND,
      state: CatalogSystemStateSchema,
      read: (ids) =>
        createCatalogSystemEntityRead(resolveCatalogEntityService())(ids),
    });
    groupEntity = entityPoint.defineEntity<CatalogGroupState>({
      kind: CATALOG_GROUP_ENTITY_KIND,
      state: CatalogGroupStateSchema,
      read: (ids) =>
        createCatalogGroupEntityRead(resolveCatalogEntityService())(ids),
    });
    entityPoint.registerChangeDeriver({
      kind: CATALOG_SYSTEM_ENTITY_KIND,
      derive: deriveCatalogSystemTriggerEvents,
      toPayload: catalogSystemChangeToPayload,
    });
    entityPoint.registerChangeDeriver({
      kind: CATALOG_GROUP_ENTITY_KIND,
      derive: deriveCatalogGroupTriggerEvents,
      toPayload: catalogGroupChangeToPayload,
    });

    // ─── GitOps Entity Kind Registration ───────────────────────────────
    // Mutable DB reference — populated during init(), consumed by reconcile closures.
    // Safe because reconcile is only called during sync (afterPluginsReady), by which
    // point init() has already completed.
    let gitopsDb: SafeDatabase<typeof schema> | undefined;

    const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);

    // Register kind: System
    kindRegistry.registerKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      // Free-form custom fields (mirror "Environment"). `z.record` keeps GitOps
      // in step with the free-form metadata decision: `spec.fields` surface to
      // health-check config templating as `{{ system.metadata.<key> }}`.
      specSchema: z.object({
        fields: z.record(z.string(), z.unknown()).optional(),
      }),
      reconcile: async ({ entity, existingEntityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        const entityService = new EntityService(gitopsDb);
        const displayName = entity.metadata.title ?? entity.metadata.name;
        const description = entity.metadata.description;
        const metadata = entity.spec.fields ?? {};

        if (existingEntityId) {
          await entityService.updateSystem(existingEntityId, {
            name: displayName,
            description,
            metadata,
          });
          context.logger.info(
            `GitOps: updated System "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        }

        const system = await entityService.createSystem({
          name: displayName,
          description,
          metadata,
        });
        context.logger.info(
          `GitOps: created System "${displayName}" (id: ${system.id})`,
        );
        return { entityId: system.id };
      },
      delete: async ({ entityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        if (!entityId) return;
        const entityService = new EntityService(gitopsDb);
        await entityService.deleteSystem(entityId);
        context.logger.info(`GitOps: deleted System (id: ${entityId})`);
      },
    });

    // Register kind extension: System -> groups
    kindRegistry.registerKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "groups",
      specSchema: z.array(entityRefSchema).optional(),
      reconcile: async ({ entity, extensionSpec, entityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        if (!extensionSpec || extensionSpec.length === 0) return;

        const entityService = new EntityService(gitopsDb);
        const systemEntityId = entityId;

        const desiredGroupIds = new Set<string>();

        for (const entry of extensionSpec) {
          const groupId = await context.resolveEntityRef({
            kind: entry.kind,
            entityName: entry.name,
          });

          if (!groupId) {
            throw new Error(
              `Cannot resolve ${entry.kind} ref "${entry.name}" — ensure the entity exists`
            );
          }

          desiredGroupIds.add(groupId);

          await entityService.addSystemToGroup({
            groupId: groupId,
            systemId: systemEntityId,
          });

          context.logger.info(
            `GitOps: associated System "${entity.metadata.name}" with Group "${entry.name}" (${groupId})`
          );
        }

        // Remove stale associations not in the spec
        const currentAssociations = await entityService.getGroupsForSystem(systemEntityId);
        for (const existing of currentAssociations) {
          if (!desiredGroupIds.has(existing.groupId)) {
            await entityService.removeSystemFromGroup({
              groupId: existing.groupId,
              systemId: systemEntityId,
            });
            context.logger.info(
              `GitOps: removed stale association ${existing.groupId} from System "${entity.metadata.name}"`
            );
          }
        }
      },
    });

    // Register kind: Group
    kindRegistry.registerKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Group",
      specSchema: z.object({}),
      reconcile: async ({ entity, existingEntityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        const entityService = new EntityService(gitopsDb);
        const displayName = entity.metadata.title ?? entity.metadata.name;

        if (existingEntityId) {
          await entityService.updateGroup(existingEntityId, {
            name: displayName,
          });
          context.logger.info(
            `GitOps: updated Group "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        }

        const group = await entityService.createGroup({
          name: displayName,
        });
        context.logger.info(
          `GitOps: created Group "${displayName}" (id: ${group.id})`,
        );
        return { entityId: group.id };
      },
      delete: async ({ entityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        if (!entityId) return;
        const entityService = new EntityService(gitopsDb);
        await entityService.deleteGroup(entityId);
        context.logger.info(`GitOps: deleted Group (id: ${entityId})`);
      },
    });

    // Register kind: Environment (mirror "Group")
    kindRegistry.registerKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Environment",
      // Free-form custom fields. `z.record` keeps GitOps in step with the
      // free-form metadata decision (v1): fields surface in templating verbatim.
      specSchema: z.object({
        fields: z.record(z.string(), z.unknown()).optional(),
      }),
      reconcile: async ({ entity, existingEntityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        const entityService = new EntityService(gitopsDb);
        const displayName = entity.metadata.title ?? entity.metadata.name;
        const description = entity.metadata.description;
        const metadata = entity.spec.fields ?? {};

        if (existingEntityId) {
          await entityService.updateEnvironment(existingEntityId, {
            name: displayName,
            description,
            metadata,
          });
          context.logger.info(
            `GitOps: updated Environment "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        }

        const environment = await entityService.createEnvironment({
          name: displayName,
          description,
          metadata,
        });
        context.logger.info(
          `GitOps: created Environment "${displayName}" (id: ${environment.id})`,
        );
        return { entityId: environment.id };
      },
      delete: async ({ entityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        if (!entityId) return;
        const entityService = new EntityService(gitopsDb);
        await entityService.deleteEnvironment(entityId);
        // Same cleanup signal as the admin API, so streams drop the reference.
        await storedEmitHook?.(catalogHooks.environmentDeleted, {
          environmentId: entityId,
        });
        context.logger.info(`GitOps: deleted Environment (id: ${entityId})`);
      },
    });

    // Register kind extension: System -> environments (mirror System -> groups)
    kindRegistry.registerKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "environments",
      specSchema: z.array(entityRefSchema).optional(),
      reconcile: async ({ entity, extensionSpec, entityId, context }) => {
        if (!gitopsDb) throw new Error("Catalog database not initialized");
        if (!extensionSpec || extensionSpec.length === 0) return;

        const entityService = new EntityService(gitopsDb);
        const systemEntityId = entityId;

        const desiredEnvironmentIds = new Set<string>();

        for (const entry of extensionSpec) {
          const environmentId = await context.resolveEntityRef({
            kind: entry.kind,
            entityName: entry.name,
          });

          if (!environmentId) {
            throw new Error(
              `Cannot resolve ${entry.kind} ref "${entry.name}" — ensure the entity exists`,
            );
          }

          desiredEnvironmentIds.add(environmentId);

          await entityService.addSystemToEnvironment({
            environmentId,
            systemId: systemEntityId,
          });

          context.logger.info(
            `GitOps: associated System "${entity.metadata.name}" with Environment "${entry.name}" (${environmentId})`,
          );
        }

        // Remove stale associations not in the spec
        const currentAssociations =
          await entityService.getEnvironmentsForSystem(systemEntityId);
        for (const existing of currentAssociations) {
          if (!desiredEnvironmentIds.has(existing.environmentId)) {
            await entityService.removeSystemFromEnvironment({
              environmentId: existing.environmentId,
              systemId: systemEntityId,
            });
            context.logger.info(
              `GitOps: removed stale association ${existing.environmentId} from System "${entity.metadata.name}"`,
            );
          }
        }
      },
    });

    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        logger: coreServices.logger,
        cacheManager: coreServices.cacheManager,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
        signalService: coreServices.signalService,
      },
      // Phase 2: Register router only - no RPC calls to other plugins
      init: async ({
        database,
        rpc,
        rpcClient,
        logger,
        cacheManager,
        resourceResolverRegistry,
        signalService,
      }) => {
        usageMetrics.registerSizeMetric(
          {
            key: "systems",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.systems);
              return Number(row?.n ?? 0);
            },
          },
          pluginMetadata,
        );
        logger.debug("Initializing Catalog Backend...");

        // Populate the mutable DB reference for GitOps reconcile closures
        gitopsDb = database as SafeDatabase<typeof schema>;

        const typedDb = database as SafeDatabase<typeof schema>;

        // Resolve/search systems by name for the Teams admin UI (team grants
        // are stored as opaque catalog.system:<id> rows). Lets the auth backend
        // render grants by name and power the grant picker without depending on
        // catalog.
        resourceResolverRegistry.register("catalog.system", {
          readAccessRuleId: qualifyAccessRuleId(
            pluginMetadata,
            catalogAccess.system.read,
          ),
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({ id: schema.systems.id, name: schema.systems.name })
              .from(schema.systems)
              .where(inArray(schema.systems.id, ids));
            return new Map(rows.map((r) => [r.id, r.name]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({ id: schema.systems.id, name: schema.systems.name })
              .from(schema.systems)
              .where(ilike(schema.systems.name, `%${query}%`))
              .limit(limit);
            return rows;
          },
        });

        // Groups and environments are team-manageable too (their WRITES are
        // team-scoped), so their grants (`catalog.group:<id>` /
        // `catalog.environment:<id>`) must render by name in the Teams admin UI.
        resourceResolverRegistry.register("catalog.group", {
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({ id: schema.groups.id, name: schema.groups.name })
              .from(schema.groups)
              .where(inArray(schema.groups.id, ids));
            return new Map(rows.map((r) => [r.id, r.name]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({ id: schema.groups.id, name: schema.groups.name })
              .from(schema.groups)
              .where(ilike(schema.groups.name, `%${query}%`))
              .limit(limit);
            return rows;
          },
        });

        resourceResolverRegistry.register("catalog.environment", {
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({
                id: schema.environments.id,
                name: schema.environments.name,
              })
              .from(schema.environments)
              .where(inArray(schema.environments.id, ids));
            return new Map(rows.map((r) => [r.id, r.name]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({
                id: schema.environments.id,
                name: schema.environments.name,
              })
              .from(schema.environments)
              .where(ilike(schema.environments.name, `%${query}%`))
              .limit(limit);
            return rows;
          },
        });

        // Publish the EntityService for the PLUGIN-BACKED catalog entity
        // `read` accessors (defined in register()). Mutations only run from
        // here onward, so the lazy `read` closures always find it resolved.
        catalogEntityServiceRef = new EntityService(typedDb);

        // Get notification client for group management and sending notifications
        const notificationClient = rpcClient.forPlugin(NotificationApi);
        const authClient = rpcClient.forPlugin(AuthApi);
        const gitOpsClient = rpcClient.forPlugin(GitOpsApi);

        // Triage (Home): the "My teams" scope and the system directory
        // (names, links, owner teams, readable-system count). Triage is a
        // platform plugin and imports no catalog package; we contribute.
        const triageScopes = env.getExtensionPoint(triageScopeExtensionPoint);
        triageScopes.registerScope(
          createTeamsTriageScope({ authClient }),
          pluginMetadata,
        );
        triageScopes.provideDirectory(
          createTriageSystemDirectory({
            authClient,
            onSystemDeleted: (listener) => {
              systemDeletedListeners.push(listener);
            },
            reader: {
              searchSystemNames: async ({ systemIds, query, limit, offset }) => {
                if (systemIds.length === 0) return { systems: [], total: 0 };
                const where = and(
                  inArray(schema.systems.id, systemIds),
                  query === ""
                    ? undefined
                    : ilike(schema.systems.name, `%${escapeLike(query)}%`),
                );
                const [systems, [counted]] = await Promise.all([
                  typedDb
                    .select({
                      id: schema.systems.id,
                      name: schema.systems.name,
                    })
                    .from(schema.systems)
                    .where(where)
                    .orderBy(asc(schema.systems.name), asc(schema.systems.id))
                    .limit(limit)
                    .offset(offset),
                  typedDb
                    .select({ total: sql<number>`count(*)::int` })
                    .from(schema.systems)
                    .where(where),
                ]);
                return { systems, total: Number(counted?.total ?? 0) };
              },
              listSystemNames: async ({ systemIds }) =>
                typedDb
                  .select({ id: schema.systems.id, name: schema.systems.name })
                  .from(schema.systems)
                  .where(inArray(schema.systems.id, systemIds)),
              listSystemIdsInEnvironment: async ({ environmentId }) => {
                // In the environment, or assigned to none (applies everywhere).
                const rows = await typedDb
                  .select({ id: schema.systems.id })
                  .from(schema.systems)
                  .where(
                    sql`${schema.systems.id} IN (SELECT ${schema.systemsEnvironments.systemId} FROM ${schema.systemsEnvironments} WHERE ${schema.systemsEnvironments.environmentId} = ${environmentId}) OR ${schema.systems.id} NOT IN (SELECT ${schema.systemsEnvironments.systemId} FROM ${schema.systemsEnvironments})`,
                  );
                return rows.map((r) => r.id);
              },
              listAllSystemIds: async () => {
                const rows = await typedDb
                  .select({ id: schema.systems.id })
                  .from(schema.systems);
                return rows.map((r) => r.id);
              },
            },
          }),
          pluginMetadata,
        );

        // "My tasks" on Home: the systems whose on-call contact is the user.
        env.getExtensionPoint(triageTasksExtensionPoint).contribute(
          createOnCallTaskSource({
            resolver: createSystemAccessResolver(rpcClient),
            reader: {
              listUserContacts: ({ userId }) =>
                typedDb
                  .select({
                    systemId: schema.systemContacts.systemId,
                    systemName: schema.systems.name,
                    label: schema.systemContacts.label,
                  })
                  .from(schema.systemContacts)
                  .innerJoin(
                    schema.systems,
                    eq(schema.systems.id, schema.systemContacts.systemId),
                  )
                  .where(eq(schema.systemContacts.userId, userId)),
            },
          }),
          pluginMetadata,
        );

        const cache = createCatalogCache({ cacheManager, logger });

        // System hub reads: contributors from the registry, platform sources
        // through clients bound to the caller.
        const hubEntityService = new EntityService(typedDb);
        const systemHub = createSystemHubService({
          listContributors: () => systemHubRegistry.list(),
          // D10: triage owns the banner status (catalog is the more specific
          // package, so it reads triage; triage never imports catalog).
          statusSource: createTriageStatusSource(),
          resolveEnvironmentNames: (systemId) =>
            resolveSystemEnvironmentNames({
              entityService: hubEntityService,
              systemId,
            }),
        });
        const platformClientsFor = createCallerPlatformClients({
          rpcClient,
          internalUrl: process.env.INTERNAL_URL || "http://localhost:3000",
        });

        // Register oRPC router with notification client and auth client
        const catalogRouter = createCatalogRouter({
          database: typedDb,
          notificationClient,
          authClient,
          gitOpsClient,
          pluginId: pluginMetadata.pluginId,
          cache,
          logger,
          signalService,
          getSystemEntity: () => systemEntity,
          getGroupEntity: () => groupEntity,
          systemHub,
          platformClientsFor,
        });
        rpc.registerRouter(catalogRouter, catalogContract);

        // Register this plugin's AI tools (system + group + membership) into
        // the AI registry via the extension point - owned here, not in
        // ai-backend. The tools go through the USER-SCOPED client passed at
        // call time, so handler-side authorization is enforced exactly as a
        // direct UI/RPC call.
        // Who may READ a catalog system / group, for notification groups tied
        // to them (listing, subscribing, and dispatch fan-out).
        env
          .getExtensionPoint(notificationResourceAccessExtensionPoint)
          .registerResourceAccessResolver(
            createCatalogNotificationAccessResolver({ authClient }),
            pluginMetadata,
          );

        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildCatalogAiTools()) {
          aiToolExt.registerTool(tool, pluginMetadata);
        }
        // The access rules that gate a catalog system, so the AI platform can
        // authorize `system`-scoped memories without importing catalog.
        env
          .getExtensionPoint(aiSystemScopeExtensionPoint)
          .registerSystemScope(
            {
              read: catalogAccess.system.read,
              manage: catalogAccess.system.manage,
            },
            pluginMetadata,
          );
        // "Investigating one system": the hub read chain for agents.
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildCatalogGuidance()) {
          aiGuidanceExt.contribute(section, pluginMetadata);
        }

        // Register catalog systems as searchable in the command palette
        registerSearchProvider({
          pluginMetadata,
          provider: {
            id: "systems",
            name: "Systems",
            priority: 100, // High priority - systems are primary search target
            search: async (query, { filterAccessibleIds }) =>
              searchCatalogSystems({
                systems: await typedDb.select().from(schema.systems),
                query,
                filterAccessibleIds,
              }),
          },
          commands: [
            {
              id: "create",
              title: "Create system",
              subtitle: "Add a new system to the catalog",
              iconName: "Activity",
              route: catalogConfigureHref({ create: true }),
              requiredAccessRules: [catalogAccess.system.manage],
            },
            {
              id: "manage",
              title: "Manage systems",
              subtitle: "Manage systems in the catalog",
              iconName: "Activity",
              shortcuts: ["meta+shift+s", "ctrl+shift+s"],
              route: catalogConfigureHref({ create: false }),
              requiredAccessRules: [catalogAccess.system.manage],
            },
          ],
        });

        logger.debug("✅ Catalog Backend initialized.");
      },
      // Phase 3: Safe to make RPC calls after all plugins are ready
      afterPluginsReady: async ({
        database,
        rpcClient,
        logger,
        emitHook,
        onHook,
        cacheManager,
        signalService,
      }) => {
        const typedDb = database as SafeDatabase<typeof schema>;
        storedEmitHook = emitHook;

        // Re-emit `catalog.system.situation_changed` for every hub source's
        // change hooks, so open system pages refresh their hub reads.
        subscribeSystemHubChangeHooks({
          contributors: [
            ...systemHubRegistry.list(),
            // Status pages, automation runs and GitOps syncs: platform hooks
            // adapted to the same shape (see platform-changes.ts).
            ...createPlatformChangeContributors(),
          ],
          onHook,
          signalService,
          logger,
        });
        const notificationClient = rpcClient.forPlugin(NotificationApi);

        // Catalog owns the platform's "system" and "group" notification
        // target types. Register both target types, then push the
        // current set of resources + parent edges to notification-
        // backend in one shot. Per-resource notification group
        // provisioning happens server-side from this signal.
        await bootstrapNotificationTargets(typedDb, notificationClient, logger);

        // Register automation actions. The `update_metadata` action mirrors
        // its edit into the `catalog-system` entity, whose deriver fires the
        // `catalog.updated` trigger event downstream (§10.4).
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        const entityService = new EntityService(typedDb);
        const cache = createCatalogCache({ cacheManager, logger });
        for (const action of createCatalogActions({
          entityService,
          cache,
          getSystemEntity: () => systemEntity,
        })) {
          automationActions.registerAction(action, pluginMetadata);
        }

        // Tell subscribers (triage) once per cluster when a system is deleted:
        // the `catalog-system` entity tombstone, delivered work-queue style.
        entityPoint.onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            for (const listener of systemDeletedListeners) {
              try {
                await listener({ systemId: change.id });
              } catch (error) {
                logger.warn(
                  `System-deleted listener failed for ${change.id}: ${String(error)}`,
                );
              }
            }
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "catalog-system-deleted-listeners",
          },
        });

        // Subscribe to user deletion to clean up user contacts
        onHook(
          authHooks.userDeleted,
          async ({ userId }) => {
            logger.debug(`Cleaning up contacts for deleted user: ${userId}`);
            const userCleanupService = new EntityService(typedDb);
            await userCleanupService.deleteContactsByUserId(userId);
            logger.debug(`Cleaned up contacts for user: ${userId}`);
          },
          { mode: "work-queue", workerGroup: "user-cleanup" },
        );
      },
    });
  },
});

/**
 * Register the catalog target types and seed every existing system /
 * group as a known resource. Runs every startup (idempotent on the
 * notification-backend side via primary-key upsert) so resources stay
 * in sync even if catalog and notification-backend are restarted in
 * different orders.
 */
async function bootstrapNotificationTargets(
  database: SafeDatabase<typeof schema>,
  notificationClient: InferClient<typeof NotificationApi>,
  logger: { debug: (msg: string) => void },
) {
  try {
    await Promise.all([
      notificationClient.registerNotificationTarget(
        targetToRegistration(catalogSystemTarget),
      ),
      notificationClient.registerNotificationTarget(
        targetToRegistration(catalogGroupTarget),
      ),
    ]);

    const systems = await database.select().from(schema.systems);
    const groups = await database.select().from(schema.groups);

    if (systems.length > 0) {
      await notificationClient.upsertNotificationResources({
        targetTypeId: catalogSystemTarget.targetTypeId,
        resources: systems.map((s) => ({
          resourceKey: s.id,
          displayLabel: s.name,
        })),
      });
    }

    if (groups.length > 0) {
      await notificationClient.upsertNotificationResources({
        targetTypeId: catalogGroupTarget.targetTypeId,
        resources: groups.map((g) => ({
          resourceKey: g.id,
          displayLabel: g.name,
        })),
      });
    }

    // Seed parent edges from the systems_groups join table so the
    // dispatcher can walk inheritance without re-querying catalog at
    // notification time.
    const memberships = await database.select().from(schema.systemsGroups);
    const parentsBySystem = new Map<string, string[]>();
    for (const m of memberships) {
      const arr = parentsBySystem.get(m.systemId) ?? [];
      arr.push(m.groupId);
      parentsBySystem.set(m.systemId, arr);
    }
    for (const [systemId, parentGroupIds] of parentsBySystem) {
      await notificationClient.setNotificationResourceParents({
        childTargetTypeId: catalogSystemTarget.targetTypeId,
        childResourceKey: systemId,
        parents: parentGroupIds.map((groupId) => ({
          parentTargetTypeId: catalogGroupTarget.targetTypeId,
          parentResourceKey: groupId,
        })),
      });
    }

    logger.debug(
      `Bootstrapped notification targets: ${systems.length} systems, ${groups.length} groups, ${memberships.length} parent edges`,
    );
  } catch (error) {
    logger.debug(
      `Failed to bootstrap notification targets: ${
        extractErrorMessage(error, "Unknown error")
      }`,
    );
  }
}
