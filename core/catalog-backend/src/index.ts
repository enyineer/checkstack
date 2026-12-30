import { legacyApi } from "./legacy-api";
import { notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import {
  createBackendPlugin,
  type EmitHookFn,
  type SafeDatabase,
  containsPattern,
  optional,
} from "@checkstack/backend-api";
import { coreServices } from "@checkstack/backend-api";
import { and, asc, eq, inArray, ilike, sql } from "drizzle-orm";
import { aiGuidanceExtensionPoint, aiSystemScopeExtensionPoint } from "@checkstack/ai-backend-api";
import { buildCatalogGuidance } from "./ai/guidance";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerCatalogEmbedWidgets } from "./embed-widget";
import { systemHubExtensionPoint } from "@checkstack/catalog-backend-api";
import { createSystemHubRegistry } from "./system-hub/registry";
import { createSystemHubService } from "./system-hub/hub-service";
import { createTriageStatusSource } from "./system-hub/platform-sources";
import { resolveSystemEnvironmentNames } from "./system-hub/environment-names";
import { createCallerPlatformClients } from "./system-hub/caller-clients";
import { subscribeSystemHubChangeHooks } from "./system-hub/change-hooks";
import { createPlatformChangeContributors } from "./system-hub/platform-changes";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint, automationTargetProviderExtensionPoint, automationTemplateExtensionPoint, entityExtensionPoint, type EntityHandle } from "@checkstack/automation-backend-api";
import { catalogAutomationTemplates } from "./automation-templates";
import {
  createCatalogTargetProviders,
  createCatalogTargetStore,
} from "./automation-targets";
import {
  notifyTargetMembershipChanged,
  setTargetMembershipNotifier,
  teamGrantChangeToMembership,
} from "./target-membership";
import {
  catalogGroupEntity,
  catalogSystemEntity,
  catalogGroupChangeToPayload,
  catalogSystemChangeToPayload,
  createCatalogGroupEntityRead,
  createCatalogSystemEntityRead,
  type CatalogGroupState,
  type CatalogSystemState,
} from "./catalog-entity";
import {
  catalogSystemResource,
  catalogGroupResource,
  catalogEnvironmentResource,
  catalogCapabilities,
  catalogAccess,
  pluginMetadata,
  catalogContract,
  catalogConfigureHref,
  catalogSystemTarget,
  catalogGroupTarget } from "@checkstack/catalog-common";
import { createCatalogRouter } from "./router";
import { createCatalogCache } from "./cache";
import {
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import { AuthApi, authGrantHooks } from "@checkstack/auth-common";
import { GitOpsApi } from "@checkstack/gitops-common";
import { triageSystemDirectoryExtensionPoint } from "@checkstack/triage-backend-api/host";
import { triageScopeExtensionPoint, triageCoverageGapExtensionPoint } from "@checkstack/triage-backend-api";
import {
  createTeamsTriageScope,
  createTriageSystemDirectory,
} from "./triage-scope";
import { createNoOwnerCoverageGap } from "./coverage-gaps";
import {
  type InferClient,
  countLabel,
  extractErrorMessage } from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { createSystemMatchReader, searchCatalogSystems } from "./system-search";
import { createCatalogNotificationAccessResolver } from "./notification-access";
import { EntityService } from "./services/entity-service";
import { registerCatalogGitOpsKinds } from "./catalog-gitops-register";
import {
  createCatalogWriteService,
  type CatalogWriteService,
} from "./services/catalog-writes";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";

import {
  catalogTriggers,
  createCatalogActions,
  systemRecordArtifactType,
} from "./automations";

// Database schema is still needed for types in creating the router
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { catalogTourContribution } from "@checkstack/catalog-common";

export let db: SafeDatabase<typeof schema> | undefined;

// Hook emitter, available from afterPluginsReady on (GitOps deletes run later).
let storedEmitHook: EmitHookFn | undefined;

/** Escape LIKE wildcards so user input matches literally inside an ILIKE pattern. */
export {
  type CatalogSystemState,
  type CatalogGroupState,
} from "./catalog-entity";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const systemRegistration = env.registerResource({ resource: catalogSystemResource });
    const groupRegistration = env.registerResource({ resource: catalogGroupResource });
    const environmentRegistration = env.registerResource({ resource: catalogEnvironmentResource }
    );
    env.registerCapabilities(Object.values(catalogCapabilities));

    // ─── System hub ────────────────────────────────────────────────────
    // Domain plugins contribute their per-system situation + activity here
    // (buffered behind the extension point, so load order does not matter).
    const systemHubRegistry = createSystemHubRegistry();
    env.registerExtensionPoint({ ref: systemHubExtensionPoint, create: systemHubRegistry.extensionPoint }
    );

    env.registerInit({
      clients: {
        auth: AuthApi,
        notification: NotificationApi,
        gitops: optional(GitOpsApi),
      },
      schema,
      deps: {
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        logger: coreServices.logger,
        cacheManager: coreServices.cacheManager,
        signalService: coreServices.signalService,
      },
      // Phase 2: Register router only - no RPC calls to other plugins
      init: async ({ clients: { notification: notificationClient, auth: authClient },
        database,
        rpc,
        rpcClient,
        logger,
        cacheManager,
        signalService,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(catalogTourContribution);
        // Ready-made automations for the template gallery.
        for (const template of catalogAutomationTemplates) {
          env.getExtensionPoint(automationTemplateExtensionPoint).register(template);
        }
        // Opt-in anonymous usage reporting: contribute bucketed sizes (see
        // usage-reporting-backend). Inert unless an admin opted in.
        const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);
        // ─── Automation Platform: triggers + artifact type ─────────────────
        // Buffered behind the extension point until automation-backend's
        // register() runs. The action factory is wired in afterPluginsReady
        // below — that's where `emitHook` becomes available, which the
        // `update_metadata` action needs in order to fire `systemUpdated`.
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(systemRecordArtifactType);
        usageMetrics.register({ kind: "size",
            id: "systems",
            label: "Systems",
            description: "Number of catalog systems (bucketed).",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.systems);
              return Number(row?.n ?? 0);
            },
          },
        );
        logger.debug("Initializing Catalog Backend...");

        const typedDb = database as SafeDatabase<typeof schema>;

        // GitOps kinds (schema and docs live in catalog-gitops-kinds.ts, the
        // reconcile logic in catalog-gitops-register.ts).
        // Every GitOps write goes through the SAME write service as the RPC
        // router (built below, once the cache and entities exist), so the two
        // paths can never diverge in their side effects.
        const writesRef: { current?: CatalogWriteService } = {};
        const catalogEntityService = new EntityService(typedDb);
        registerCatalogGitOpsKinds({
          kindRegistry: env.getExtensionPoint(entityKindExtensionPoint),
          getWrites: () => {
            if (!writesRef.current) {
              throw new Error("Catalog write service is not initialized yet");
            }
            return writesRef.current;
          },
          getReads: () => catalogEntityService,
        });

        // Automation targets: catalog provides all four dimensions (systems,
        // groups, environments, teams) for outcome triggers and conditions.
        // automation-backend imports no catalog package; we contribute.
        const targetProviders = env.getExtensionPoint(
          automationTargetProviderExtensionPoint,
        );
        for (const provider of createCatalogTargetProviders({
          store: createCatalogTargetStore({ db: typedDb }),
          authClient,
        })) {
          targetProviders.register(provider);
        }
        // Group-membership / environment-link changes reach the automation
        // platform through ONE seam (`target-membership.ts`, called by every
        // EntityService membership write). automation-backend buffers changes
        // reported before it is ready and re-evaluates first / all outcome
        // triggers on a cluster-wide work-queue hook.
        setTargetMembershipNotifier({
          notify: (change) => targetProviders.membershipChanged(change),
          logger,
        });

        // ─── Reactive catalog entities (§10.4) ─────────────────────────────
        // PLUGIN-BACKED (Model B): the `systems` / `groups` tables ARE the
        // current-state storage. `read` routes straight to the EntityService's
        // batched authoritative read — no framework `entity_state` row, so no
        // `indexes` (those only apply to store-backed kinds).
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const systemEntity: EntityHandle<CatalogSystemState> =
          entityPoint.defineEntity({
          ...catalogSystemEntity,
          read: (ids) =>
            createCatalogSystemEntityRead(catalogEntityService)(ids),
          triggers: catalogTriggers,
          toPayload: catalogSystemChangeToPayload,
        });
        const groupEntity: EntityHandle<CatalogGroupState> =
          entityPoint.defineEntity({
          ...catalogGroupEntity,
          read: (ids) =>
            createCatalogGroupEntityRead(catalogEntityService)(ids),
          toPayload: catalogGroupChangeToPayload,
        });

        // Resolve/search systems by name for the Teams admin UI (team grants
        // are stored as opaque catalog.system:<id> rows). Lets the auth backend
        // render grants by name and power the grant picker without depending on
        // catalog.
        systemRegistration.provide({ resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({ id: schema.systems.id, name: schema.systems.name })
              .from(schema.systems)
              .where(inArray(schema.systems.id, ids));
            return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name }]));
          },
          search: async ({ query, limit }) => {
            const rows = await typedDb
              .select({ id: schema.systems.id, name: schema.systems.name })
              .from(schema.systems)
              .where(ilike(schema.systems.name, containsPattern(query)))
              .limit(limit);
            return { items: rows };
          },
        } });

        // Groups and environments are team-manageable too (their WRITES are
        // team-scoped), so their grants (`catalog.group:<id>` /
        // `catalog.environment:<id>`) must render by name in the Teams admin UI.
        groupRegistration.provide({ resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({ id: schema.groups.id, name: schema.groups.name })
              .from(schema.groups)
              .where(inArray(schema.groups.id, ids));
            return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name }]));
          },
          search: async ({ query, limit }) => {
            const rows = await typedDb
              .select({ id: schema.groups.id, name: schema.groups.name })
              .from(schema.groups)
              .where(ilike(schema.groups.name, containsPattern(query)))
              .limit(limit);
            return { items: rows };
          },
        } });

        environmentRegistration.provide({ resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({
                id: schema.environments.id,
                name: schema.environments.name,
              })
              .from(schema.environments)
              .where(inArray(schema.environments.id, ids));
            return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name }]));
          },
          search: async ({ query, limit }) => {
            const rows = await typedDb
              .select({
                id: schema.environments.id,
                name: schema.environments.name,
              })
              .from(schema.environments)
              .where(ilike(schema.environments.name, containsPattern(query)))
              .limit(limit);
            return { items: rows };
          },
        } });


        // Get notification client for group management and sending notifications

        // Triage (Home): the "My teams" scope and the system directory
        // (names, links, owner teams, readable-system count). Triage is a
        // platform plugin and imports no catalog package; we contribute.
        // Home's "without owning team" coverage gap.
        env
          .getExtensionPoint(triageCoverageGapExtensionPoint)
          .register(createNoOwnerCoverageGap({ authClient }));

        const triageScopes = env.getExtensionPoint(triageScopeExtensionPoint);
        triageScopes.register(
          createTeamsTriageScope({ authClient }),
        );
        env.getExtensionPoint(triageSystemDirectoryExtensionPoint).register(
          createTriageSystemDirectory({
            authClient,
            reader: {
              searchSystemNames: async ({ systemIds, query, limit, offset }) => {
                if (systemIds.length === 0) return { systems: [], total: 0 };
                const where = and(
                  inArray(schema.systems.id, systemIds),
                  query === ""
                    ? undefined
                    : ilike(schema.systems.name, containsPattern(query)),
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
              environmentExists: async ({ environmentId }) => {
                const rows = await typedDb
                  .select({ id: schema.environments.id })
                  .from(schema.environments)
                  .where(eq(schema.environments.id, environmentId))
                  .limit(1);
                return rows.length > 0;
              },
              listAllSystemIds: async () => {
                const rows = await typedDb
                  .select({ id: schema.systems.id })
                  .from(schema.systems);
                return rows.map((r) => r.id);
              },
            },
          }),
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

        const catalogWrites = createCatalogWriteService({
          store: catalogEntityService,
          systemRegistration,
          authClient,
          notificationClient,
          cache,
          logger,
          signalService,
          getSystemEntity: () => systemEntity,
          getGroupEntity: () => groupEntity,
          getEmitHook: () => storedEmitHook,
        });
        writesRef.current = catalogWrites;

        // Register oRPC router with notification client and auth client
        const catalogRouter = createCatalogRouter({
          database: typedDb,
          notificationClient,
          authClient,
          pluginId: pluginMetadata.pluginId,
          cache,
          logger,
          signalService,
          getSystemEntity: () => systemEntity,
          getGroupEntity: () => groupEntity,
          catalogWrites,
          systemHub,
          platformClientsFor,
        });
        rpc.registerRouter({ router: catalogRouter, contract: catalogContract, legacyApi });
        registerCatalogEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));

        // Catalog owns the "system" and "group" follow targets: users follow
        // a group (covering its systems) or a single system. The notification
        // platform persists both once every plugin is ready.
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(catalogGroupTarget);
        follows.registerTarget(catalogSystemTarget);

        // Who may READ a catalog system / group, for the follows and
        // notifications about them (listing, following, and dispatch fan-out).
        env
          .getExtensionPoint(notificationResourceAccessExtensionPoint)
          .register(
            createCatalogNotificationAccessResolver({ authClient }),
          );

        // The access rules that gate a catalog system, so the AI platform can
        // authorize `system`-scoped memories without importing catalog.
        const aiSystemScope = env.getExtensionPoint(aiSystemScopeExtensionPoint);
        aiSystemScope.register({
          scopes: {
            system: {
              read: catalogAccess.system.read,
              manage: catalogAccess.system.manage,
            },
          },
        });
        // "Investigating one system": the hub read chain for agents.
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildCatalogGuidance()) {
          aiGuidanceExt.register(section);
        }

        // Register catalog systems as searchable in the command palette
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          providers: [
            {
              id: "systems",
              label: "Systems",
              order: 0, // First: systems are the primary search target
              search: ({ query, context }) =>
                searchCatalogSystems({
                  readMatches: createSystemMatchReader({ db: typedDb }),
                  query,
                  context,
                }),
            },
          ],
          commands: [
            {
              id: "create",
              label: "Create system",
              subtitle: "Add a new system to the catalog",
              icon: "Activity",
              route: catalogConfigureHref({ create: true }),
              gate: { procedure: catalogContract.createSystem },
            },
            {
              id: "manage",
              label: "Manage systems",
              subtitle: "Manage systems in the catalog",
              icon: "Activity",
              shortcuts: ["meta+shift+s", "ctrl+shift+s"],
              route: catalogConfigureHref({ create: false }),
              gate: { procedure: catalogContract.updateSystem },
            },
          ],
        });

        logger.debug("✅ Catalog Backend initialized.");
        return { systemEntity, groupEntity, catalogWrites };
      },
      // Phase 3: Safe to make RPC calls after all plugins are ready
      afterPluginsReady: async ({ clients: { notification: notificationClient, gitops: gitopsClient },
        database,
        logger,
        emitHook,
        onHook,
        cacheManager,
        signalService,
        initResult,
      }) => {
        const { systemEntity, catalogWrites } = initResult;
        const typedDb = database as SafeDatabase<typeof schema>;
        storedEmitHook = emitHook;

        // Team grants on systems / groups decide the automation `teams`
        // target: report them through the same membership seam so first / all
        // outcome aggregates and outcome waits re-evaluate. One pod claims
        // each change (work-queue); auth stays ignorant of the listener.
        onHook({
          hook: authGrantHooks.teamGrantsChanged,
          listener: async (change) => {
            const membership = teamGrantChangeToMembership(change);
            if (membership) await notifyTargetMembershipChanged(membership);
          },
          options: {
            mode: "work-queue",
            workerGroup: "catalog-team-grant-targets",
            staleAfterSeconds: "never",
          },
        });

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

        // Catalog owns the platform's "system" and "group" notification
        // target types. Register both target types (again, idempotently, so
        // the resource upserts below never race the follow extension point's
        // flush), then push the current set of resources + parent edges
        // (system -> group) to notification-backend in one shot. The parent
        // edges are what let a follow on a group cover its systems.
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
          emitHook,
          isManagedInGit: async (entityId) =>
            gitopsClient !== undefined &&
            (await gitopsClient.getProvenance({ kind: "System", entityId })) !==
              null,
          broadcastChanged: catalogWrites.broadcastChanged,
        })) {
          automationActions.register(action);
        }

        // Subscribe to user deletion to clean up user contacts
        env.onUserDeleted({
          handler: async ({ userId }) => {
            logger.debug(`Cleaning up contacts for deleted user: ${userId}`);
            const userCleanupService = new EntityService(typedDb);
            await userCleanupService.deleteContactsByUserId(userId);
            logger.debug(`Cleaned up contacts for user: ${userId}`);
          },
        }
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
        targetTypeId: catalogSystemTarget.id,
        resources: systems.map((s) => ({
          resourceKey: s.id,
          displayLabel: s.name,
        })),
      });
    }

    if (groups.length > 0) {
      await notificationClient.upsertNotificationResources({
        targetTypeId: catalogGroupTarget.id,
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
        childTargetTypeId: catalogSystemTarget.id,
        childResourceKey: systemId,
        parents: parentGroupIds.map((groupId) => ({
          parentTargetTypeId: catalogGroupTarget.id,
          parentResourceKey: groupId,
        })),
      });
    }

    logger.debug(
      `Bootstrapped notification targets: ${countLabel({ count: systems.length, singular: "system" })}, ${countLabel({ count: groups.length, singular: "group" })}, ${countLabel({ count: memberships.length, singular: "parent edge" })}`,
    );
  } catch (error) {
    logger.debug(
      `Failed to bootstrap notification targets: ${
        extractErrorMessage(error, "Unknown error")
      }`,
    );
  }
}
