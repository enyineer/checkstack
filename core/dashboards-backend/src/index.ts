import { legacyApi } from "./legacy-api";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import { removeDashboardsOfDeletedSystem, rewriteReplacedRoles } from "./boot-lifecycle";
import {
  runUpgradeStep,
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
  namesToResources,
} from "@checkstack/backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { AuthApi } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { createCachedScope } from "@checkstack/cache-utils";
import {
  catalogSystemResource,
  filterCatalogIdsForCaller,
} from "@checkstack/catalog-common";
import {
  createSystemAccessResolver,
  filterAccessibleIds,
  triageWallViewExtensionPoint,
  type TriageWallViewProvider,
} from "@checkstack/triage-backend-api";
import {
  DASHBOARD_WALL_VIEW,
  dashboardsResource,
  dashboardsCapabilities,
  dashboardsContract,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend-api";
import { dashboardBlockExtensionPoint } from "@checkstack/dashboards-backend-api";
import { DashboardService } from "./service";
import {
  CORE_DASHBOARD_WIDGETS,
  createBuildingBlocksRegistry,
  eraseDataSourceBlock,
} from "./building-blocks";
import { createGetBuildingBlocksTool } from "./ai/building-blocks-tool";
import { createDashboardsProposeTool } from "./ai/propose-tool";
import { createInspectDashboardTool } from "./ai/inspect-tool";
import { appBaseUrl } from "./ai/view-links";
import { buildDashboardsGuidance } from "./ai/guidance";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerDashboardsEmbedWidgets } from "./embed-widget";
import { createRouter } from "./router";
import { filterDashboardsForCaller } from "./read-access";
import {
  createSnapshotReaderRegistry,
  createWidgetSnapshotReaderRegistry,
} from "./snapshots";
import {
  CORE_WIDGET_WALL_NOTES,
  SYSTEM_HEALTH_WIDGET_ID,
  systemHealthWidgetReader,
} from "./core-widget-readers";
import { createDashboardWallView } from "./wall-view";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { dashboardsTourContribution } from "@checkstack/dashboards-common";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Team access inheritance: a dashboard follows its system. Read needs a
    // role on the system; editing it needs the Editor role on the system; a
    // dashboard of a private system is hidden from global readers who have
    // no team role. A global dashboard (no system) uses direct grants only.
    const dashboardRegistration = env.registerResource({
      resource: dashboardsResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(dashboardsCapabilities));
    // Data sources and widgets, contributed by their owning plugins, so AI
    // agents can discover them and drafted dashboards are validated.
    const buildingBlocks = createBuildingBlocksRegistry();
    // The core widgets keep their persisted `dashboard.*` ids (not the plugin id
    // `dashboards`), declared as an explicit alias for this plugin only.
    const coreBlockOwnership = {
      owner: { pluginId: pluginMetadata.pluginId },
      allowedNamespaces: ["dashboard"],
    };
    for (const widget of CORE_DASHBOARD_WIDGETS) {
      buildingBlocks.registerWidget(widget, coreBlockOwnership);
    }
    // Server-side snapshot readers, contributed WITH the block they serve, so a
    // wall link to a dashboard can serve their panels. The core system-health
    // widget is read here; plugins that own a block contribute theirs.
    const snapshotReaders = createSnapshotReaderRegistry();
    const widgetReaders = createWidgetSnapshotReaderRegistry();
    widgetReaders.register({
      widgetId: SYSTEM_HEALTH_WIDGET_ID,
      reader: systemHealthWidgetReader,
      ...coreBlockOwnership,
    });
    env.registerExtensionPoint({
      ref: dashboardBlockExtensionPoint,
      create: ({ plugin }) => ({
      register: (block) => {
        const owner = { pluginId: plugin.pluginId };
        const allowedNamespaces = block.aliasNamespaces;
        switch (block.kind) {
          case "dataSource": {
            const { spec, reader } = eraseDataSourceBlock(block);
            buildingBlocks.registerDataSource(spec, { owner, allowedNamespaces });
            if (reader) {
              snapshotReaders.register({
                dataSourceId: spec.dataSourceId,
                reader,
                owner,
                allowedNamespaces,
              });
            }
            return;
          }
          case "widget": {
            const { snapshot, kind: _kind, aliasNamespaces: _alias, ...spec } = block;
            buildingBlocks.registerWidget(spec, { owner, allowedNamespaces });
            if (snapshot) {
              widgetReaders.register({
                widgetId: spec.widgetId,
                reader: snapshot,
                owner,
                allowedNamespaces,
              });
            }
            return;
          }
        }
      },
    }),
    });

    env.registerInit({
      clients: { auth: AuthApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        auth: coreServices.auth,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
        capabilities: coreServices.capabilities,
      },
      init: async ({
        logger,
        database,
        rpc,
        auth,
        rpcClient,
        cacheManager,
        capabilities,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(dashboardsTourContribution);
        // Opt-in anonymous usage reporting: contribute bucketed sizes (see
        // usage-reporting-backend). Inert unless an admin opted in.
        const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        aiToolExt.register(
          { tool: createGetBuildingBlocksTool({
            registry: buildingBlocks,
            getCapabilities: () => capabilities.getAll(),
          }) },
        );
        aiToolExt.register(
          { tool: createDashboardsProposeTool({ registry: buildingBlocks }) },
        );
        aiToolExt.register(
          { tool: createInspectDashboardTool({ baseUrl: () => appBaseUrl() }) },
        );
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildDashboardsGuidance()) {
          aiGuidanceExt.register(section);
        }

        usageMetrics.register({ kind: "size",
            name: "dashboards",
            label: "Dashboards",
            description: "Number of dashboards (bucketed).",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.dashboards);
              return Number(row?.n ?? 0);
            },
          },
        );
        const announceLinksChanged = () =>
dashboardRegistration.linksChanged();
        const service = new DashboardService(
          database as SafeDatabase<typeof schema>,
          { onLinksChanged: announceLinksChanged },
        );
        rpc.registerRouter({
          router: createRouter({
            service,
            getDataSource: (id) => buildingBlocks.getDataSource(id),
            getCapabilities: () => capabilities.getAll(),
          }),
          contract: dashboardsContract,
          legacyApi,
        }
        );
        registerDashboardsEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));

        const snapshotCache = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          onError: ({ op, error }) =>
            logger.warn(`cache ${op} failed: ${String(error)}`),
        });
        const accessResolver = createSystemAccessResolver(rpcClient);
        const wallView: TriageWallViewProvider = createDashboardWallView({
          getDashboard: ({ id }) => service.get({ id }),
          canViewDashboard: async ({ principal, dashboard }) => {
            const visible = await filterDashboardsForCaller({
              user: principal,
              auth,
              rows: [dashboard],
            });
            return visible.length > 0;
          },
          readableSystemIds: ({ principal, ids }) =>
            filterCatalogIdsForCaller({
              user: principal,
              auth,
              kind: "system",
              ids,
            }),
          accessChecksAlive: async () => {
            await auth.getAnonymousAccessRules();
            return true;
          },
          dataSourceSpec: (id) => buildingBlocks.getDataSource(id),
          snapshotReader: (id) => snapshotReaders.get(id),
          widgetSnapshotReader: (id) => widgetReaders.get(id),
          widgetUnsupportedMessage: (id) => CORE_WIDGET_WALL_NOTES[id],
          gate: async ({ principal, accessRule, resourceType, ids }) => {
            const accessible = await filterAccessibleIds({
              principal,
              accessRule,
              resourceType,
              ids,
              resolver: accessResolver,
            });
            return accessible.ids;
          },
          cache: {
            read: ({ key, ttlMs, load }) =>
              snapshotCache.wrap({ key, loader: load, ttlMs }),
          },
          rpcClient,
          onReaderError: ({ dataSourceId, error }) =>
            logger.warn(
              `wall snapshot reader ${dataSourceId} failed: ${String(error)}`,
            ),
        });
        // The `dashboards.dashboard` view of triage's wall links, bound to this
        // plugin's services.
        env
          .getExtensionPoint(triageWallViewExtensionPoint)
          .register({
            view: DASHBOARD_WALL_VIEW,
            authorizeCreate: (args) => wallView.authorizeCreate(args),
            read: (args) => wallView.read(args),
          });

        // Lets the Teams admin UI render/search dashboard grants by title.
        dashboardRegistration.provide({
          resolver: {
            resolve: async ({ ids }) => namesToResources({ names: await service.resolveNames({ ids }) }),
            search: async ({ query, limit }) => ({
              items: await service.search({ query, limit }),
            }),
          },
          links: {
            parentsOf: ({ childIds }) =>
              service.listSystemIdsByDashboard(childIds),
            childrenOf: ({ parentIds }) =>
              service.listDashboardIdsBySystems(parentIds),
          },
        });

        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "dashboards",
              title: "Dashboards",
              subtitle: "Browse system dashboards",
              iconName: "LayoutDashboard",
              route: resolveRoute(dashboardsRoutes.routes.list),
              gate: {
                any: [
                  { procedure: dashboardsContract.listDashboards },
                  { procedure: dashboardsContract.createDashboard },
                ],
              },
            },
          ],
        });

        logger.debug("✅ Dashboards backend initialized.");
      },
      afterPluginsReady: async ({ clients,
        database,
        logger,
        emitHook,
      }) => {
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);

        const service = new DashboardService(
          database as SafeDatabase<typeof schema>,
          {
            onLinksChanged: () => dashboardRegistration.linksChanged(),
          },
        );
        // The 1.0 role conversion replaced the uncustomized "users" role by
        // Viewer: dashboards that listed it follow. Idempotent on every boot.
        await runUpgradeStep({
          name: "Pointing dashboards to the roles that replaced theirs",
          logger,
          run: () => rewriteReplacedRoles({ service, auth: clients.auth, emitHook, logger }),
        });
        // A deleted user's Home pins go with them, so a recycled user id never
        // inherits another user's pins.
        env.onUserDeleted({
          handler: async ({ userId }) => {
          await service.deleteHomePinsForUser({ userId });
          logger.debug(`Removed Home pins of deleted user ${userId}`);
        },
        });
        // A deleted system takes its dashboards with it. `work-queue` delivery
        // runs the cleanup exactly once per cluster, not once per pod.
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstones only
            await removeDashboardsOfDeletedSystem({ service, systemId: change.id, emitHook, logger });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dashboards-system-cleanup",
            staleAfterSeconds: "never",
          },
        });
      },
    });
  },
});
