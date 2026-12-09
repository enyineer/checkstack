import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import {
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend";
import { registerSearchProvider } from "@checkstack/command-backend";
import { AuthApi } from "@checkstack/auth-common";
import { extractErrorMessage, qualifyAccessRuleId, resolveRoute } from "@checkstack/common";
import { createCachedScope } from "@checkstack/cache-utils";
import {
  catalogResourceTypes,
  filterCatalogIdsForCaller,
} from "@checkstack/catalog-common";
import {
  createSystemAccessResolver,
  filterAccessibleIds,
  triageWallViewExtensionPoint,
  type TriageWallViewProvider,
} from "@checkstack/triage-backend";
import {
  dashboardsAccess,
  dashboardsAccessRules,
  dashboardsCapabilities,
  dashboardsContract,
  dashboardsResourceTypes,
  dashboardsRoutes,
  pluginMetadata,
  type DataSourceQuery,
} from "@checkstack/dashboards-common";
import type { z } from "zod";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend";
import { DashboardService } from "./service";
import {
  CORE_HOME_WIDGETS,
  createBuildingBlocksRegistry,
  dashboardBuildingBlocksExtensionPoint,
} from "./building-blocks";
import { createGetBuildingBlocksTool } from "./ai/building-blocks-tool";
import { createDashboardsProposeTool } from "./ai/propose-tool";
import { createInspectDashboardTool } from "./ai/inspect-tool";
import { appBaseUrl } from "./ai/view-links";
import { buildDashboardsGuidance } from "./ai/guidance";
import { createRouter } from "./router";
import { filterDashboardsForCaller } from "./read-access";
import {
  createSnapshotReaderRegistry,
  createWidgetSnapshotReaderRegistry,
  dashboardSnapshotExtensionPoint,
  dashboardWidgetSnapshotExtensionPoint,
  type DashboardSnapshotReader,
} from "./snapshots";
import {
  CORE_WIDGET_WALL_NOTES,
  systemHealthWidgetReader,
} from "./core-widget-readers";
import { createDashboardWallView } from "./wall-view";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { dashboardsTourContribution } from "@checkstack/dashboards-common";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(dashboardsTourContribution);
    // Opt-in anonymous usage reporting: contribute bucketed sizes (see
    // usage-reporting-backend). Inert unless an admin opted in.
    const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

    env.registerAccessRules(dashboardsAccessRules);
    env.registerCapabilities(Object.values(dashboardsCapabilities));
    const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);

    // Data sources and widgets, contributed by their owning plugins, so AI
    // agents can discover them and drafted dashboards are validated.
    const buildingBlocks = createBuildingBlocksRegistry();
    for (const widget of CORE_HOME_WIDGETS) buildingBlocks.registerWidget(widget);
    env.registerExtensionPoint(dashboardBuildingBlocksExtensionPoint, {
      registerDataSource: (spec) =>
        buildingBlocks.registerDataSource({
          ...spec,
          // Erase the query type: the registry validates any stored query.
          querySchema: spec.querySchema as z.ZodType<DataSourceQuery>,
          requiredFields: [...spec.requiredFields],
        }),
      registerWidget: (spec) => buildingBlocks.registerWidget(spec),
    });

    // Server-side widget snapshot readers, contributed by the data source
    // plugins, so a wall link to a dashboard can serve their panels.
    const snapshotReaders = createSnapshotReaderRegistry();
    env.registerExtensionPoint(dashboardSnapshotExtensionPoint, {
      registerSnapshotReader: (reader) =>
        // Erase the query type: the wall view parses each query with the
        // data source spec's own schema before calling the reader.
        snapshotReaders.register(reader as unknown as DashboardSnapshotReader),
    });

    // Server-side snapshot readers of WIDGET panels (home sections placed on a
    // dashboard). The core system-health widget is read here; plugins that own
    // a widget contribute theirs.
    const widgetReaders = createWidgetSnapshotReaderRegistry();
    widgetReaders.register(systemHealthWidgetReader);
    env.registerExtensionPoint(dashboardWidgetSnapshotExtensionPoint, {
      registerWidgetSnapshotReader: (reader) => widgetReaders.register(reader),
    });

    // The `dashboard` view of triage's wall links. The provider is bound to
    // the plugin's services at init (buffered registration cannot see them).
    let wallView: TriageWallViewProvider | undefined;
    env.getExtensionPoint(triageWallViewExtensionPoint).registerWallView(
      {
        view: "dashboard",
        authorizeCreate: (args) =>
          wallView
            ? wallView.authorizeCreate(args)
            : Promise.resolve({
                ok: false as const,
                problems: ["Dashboards are still starting. Try again in a moment."],
              }),
        read: (args) =>
          wallView
            ? wallView.read(args)
            : Promise.resolve({ state: "unavailable" as const, revoke: false }),
      },
      pluginMetadata,
    );

    const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
    aiToolExt.registerTool(
      createGetBuildingBlocksTool({
        registry: buildingBlocks,
        getCapabilities: () => env.pluginManager.getAllCapabilities(),
      }),
      pluginMetadata,
    );
    aiToolExt.registerTool(
      createDashboardsProposeTool({ registry: buildingBlocks }),
      pluginMetadata,
    );
    aiToolExt.registerTool(
      createInspectDashboardTool({ baseUrl: () => appBaseUrl() }),
      pluginMetadata,
    );
    const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
    for (const section of buildDashboardsGuidance()) {
      aiGuidanceExt.contribute(section, pluginMetadata);
    }

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
        auth: coreServices.auth,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
      },
      init: async ({
        logger,
        database,
        rpc,
        resourceResolverRegistry,
        auth,
        rpcClient,
        cacheManager,
      }) => {
        usageMetrics.registerSizeMetric(
          {
            key: "dashboards",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.dashboards);
              return Number(row?.n ?? 0);
            },
          },
          pluginMetadata,
        );
        const announceLinksChanged = () =>
          resourceResolverRegistry.inheritance.linksChanged({
            childType: dashboardsResourceTypes.dashboard,
          });
        const service = new DashboardService(
          database as SafeDatabase<typeof schema>,
          { onLinksChanged: announceLinksChanged },
        );
        // Team access inheritance: a dashboard follows its system. Read needs a
        // role on the system; editing it needs the Editor role on the system; a
        // dashboard of a private system is hidden from global readers who have
        // no team role. A global dashboard (no system) uses direct grants only.
        resourceResolverRegistry.inheritance.register({
          childType: dashboardsResourceTypes.dashboard,
          parentType: catalogResourceTypes.system,
          kind: "configuration",
          parentsOf: ({ childIds }) => service.listSystemIdsByDashboard(childIds),
          childrenOf: ({ parentIds }) =>
            service.listDashboardIdsBySystems(parentIds),
        });
        rpc.registerRouter(
          createRouter({
            service,
            getDataSource: (id) => buildingBlocks.getDataSource(id),
            getCapabilities: () => env.pluginManager.getAllCapabilities(),
          }),
          dashboardsContract,
        );

        const snapshotCache = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          onError: (op, error) =>
            logger.warn(`[dashboards] cache ${op} failed: ${String(error)}`),
        });
        const accessResolver = createSystemAccessResolver(rpcClient);
        wallView = createDashboardWallView({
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
              snapshotCache.wrap(key, load, { ttlMs }),
          },
          rpcClient,
          onReaderError: ({ dataSourceId, error }) =>
            logger.warn(
              `[dashboards] wall snapshot reader ${dataSourceId} failed: ${String(error)}`,
            ),
        });

        // Lets the Teams admin UI render/search dashboard grants by title.
        resourceResolverRegistry.register(dashboardsResourceTypes.dashboard, {
          readAccessRuleId: qualifyAccessRuleId(
            pluginMetadata,
            dashboardsAccess.dashboard.read,
          ),
          resolveNames: async (ids) => service.resolveNames({ ids }),
          search: async (query, limit) => service.search({ query, limit }),
        });

        registerSearchProvider({
          pluginMetadata,
          commands: [
            {
              id: "dashboards",
              title: "Dashboards",
              subtitle: "Browse system dashboards",
              iconName: "LayoutDashboard",
              route: resolveRoute(dashboardsRoutes.routes.list),
              requiredAccessRules: [dashboardsAccess.dashboard.read],
            },
          ],
        });

        logger.debug("✅ Dashboards backend initialized.");
      },
      afterPluginsReady: async ({
        database,
        logger,
        rpcClient,
        resourceResolverRegistry,
      }) => {
        const service = new DashboardService(
          database as SafeDatabase<typeof schema>,
          {
            onLinksChanged: () =>
              resourceResolverRegistry.inheritance.linksChanged({
                childType: dashboardsResourceTypes.dashboard,
              }),
          },
        );
        // The 1.0 role conversion replaced the uncustomized "users" role by
        // Viewer: dashboards that listed it follow. Idempotent on every boot; a
        // failed read is retried on the next boot, never fatal.
        try {
          const replaced = await rpcClient.forPlugin(AuthApi).getReplacedRoles();
          for (const { fromRoleId, toRoleId } of replaced) {
            const rewritten = await service.replaceVisibleRole({
              fromRoleId,
              toRoleId,
            });
            if (rewritten > 0) {
              logger.info(
                `[dashboards] Pointed ${rewritten} dashboard(s) from role "${fromRoleId}" to "${toRoleId}".`,
              );
            }
          }
        } catch (error) {
          logger.warn(
            `[dashboards] Could not read replaced roles: ${extractErrorMessage(error)}`,
          );
        }
        // A deleted system takes its dashboards with it. `work-queue` delivery
        // runs the cleanup exactly once per cluster, not once per pod.
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstones only
            const removed = await service.deleteForSystem({ systemId: change.id });
            if (removed > 0) {
              logger.debug(
                `Removed ${removed} dashboard(s) of deleted system ${change.id}`,
              );
            }
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dashboards-system-cleanup",
          },
        });
      },
    });
  },
});

export {
  dashboardBuildingBlocksExtensionPoint,
  type DashboardBuildingBlocksExtensionPoint,
} from "./building-blocks";
export {
  dashboardWidgetSnapshotExtensionPoint,
  type DashboardWidgetSnapshotExtensionPoint,
  type DashboardWidgetSnapshotReadArgs,
  type DashboardWidgetSnapshotReader,
  type DashboardWidgetSnapshotResult,
} from "./snapshots";
export {
  dashboardSnapshotExtensionPoint,
  type DashboardSnapshotExtensionPoint,
  type DashboardSnapshotReadArgs,
  type DashboardSnapshotReader,
  type DashboardSnapshotResult,
} from "./snapshots";
