import * as schema from "./schema";
import {
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend";
import { registerSearchProvider } from "@checkstack/command-backend";
import { qualifyAccessRuleId, resolveRoute } from "@checkstack/common";
import {
  dashboardsAccess,
  dashboardsAccessRules,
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

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerAccessRules(dashboardsAccessRules);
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

    const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
    aiToolExt.registerTool(
      createGetBuildingBlocksTool({ registry: buildingBlocks }),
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
      },
      init: async ({ logger, database, rpc, resourceResolverRegistry }) => {
        const service = new DashboardService(
          database as SafeDatabase<typeof schema>,
        );
        rpc.registerRouter(createRouter({ service }), dashboardsContract);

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
      afterPluginsReady: async ({ database, logger }) => {
        const service = new DashboardService(
          database as SafeDatabase<typeof schema>,
        );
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
