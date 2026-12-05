import { createExtensionPoint } from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import {
  checkDataSourceSpec,
  type DashboardDataSourceSpec,
  type DashboardWidgetSpec,
  type DataSourceQuery,
} from "@checkstack/dashboards-common";

/**
 * Lets plugins describe their dashboard building blocks to the backend, so AI
 * agents can discover them (`dashboards.getBuildingBlocks`) and drafted
 * dashboards are validated against them (`dashboards.propose`).
 *
 * The frontend renders the same specs: a data source spec lives in the owning
 * plugin's `*-common` package and is handed to both `defineDashboardDataSource`
 * (frontend) and `registerDataSource` (backend). Registration is buffered, so
 * load order does not matter.
 */
export interface DashboardBuildingBlocksExtensionPoint {
  registerDataSource<Q extends DataSourceQuery>(
    spec: DashboardDataSourceSpec<Q>,
    pluginMetadata: PluginMetadata,
  ): void;
  registerWidget(spec: DashboardWidgetSpec, pluginMetadata: PluginMetadata): void;
}

export const dashboardBuildingBlocksExtensionPoint =
  createExtensionPoint<DashboardBuildingBlocksExtensionPoint>(
    "dashboards.buildingBlocks",
  );

/** The data sources and widgets registered on this instance. */
export interface BuildingBlocksRegistry {
  registerDataSource(spec: DashboardDataSourceSpec): void;
  registerWidget(spec: DashboardWidgetSpec): void;
  dataSources(): DashboardDataSourceSpec[];
  widgets(): DashboardWidgetSpec[];
  getDataSource(id: string): DashboardDataSourceSpec | undefined;
  getWidget(id: string): DashboardWidgetSpec | undefined;
}

export function createBuildingBlocksRegistry(): BuildingBlocksRegistry {
  const dataSources = new Map<string, DashboardDataSourceSpec>();
  const widgets = new Map<string, DashboardWidgetSpec>();
  return {
    registerDataSource(spec) {
      const problems = checkDataSourceSpec({ spec });
      if (problems.length > 0) {
        throw new Error(
          `Dashboard data source ${spec.dataSourceId} is inconsistent: ${problems.join("; ")}`,
        );
      }
      if (dataSources.has(spec.dataSourceId)) {
        throw new Error(`Dashboard data source ${spec.dataSourceId} is already registered`);
      }
      dataSources.set(spec.dataSourceId, spec);
    },
    registerWidget(spec) {
      if (widgets.has(spec.widgetId)) {
        throw new Error(`Dashboard widget ${spec.widgetId} is already registered`);
      }
      widgets.set(spec.widgetId, spec);
    },
    dataSources: () => [...dataSources.values()],
    widgets: () => [...widgets.values()],
    getDataSource: (id) => dataSources.get(id),
    getWidget: (id) => widgets.get(id),
  };
}

/**
 * The home-page sections of the built-in home layout (rendered by the core
 * `dashboard-frontend` package, which has no backend of its own). Plugins with
 * a backend register their own widgets through the extension point.
 */
export const CORE_HOME_WIDGETS: DashboardWidgetSpec[] = [
  {
    widgetId: "dashboard.welcome",
    title: "Welcome",
    description:
      "Welcome tip, queue-lag alert and the getting-started checklist. Best as the first, full-width row of a home dashboard.",
    defaultSize: { w: 24, h: 6 },
  },
  {
    widgetId: "dashboard.system-health",
    title: "System health",
    description:
      "Fleet health overview of every system the viewer can see, with the systems that need attention. The core of a home dashboard.",
    defaultSize: { w: 24, h: 14 },
  },
  {
    widgetId: "dashboard.recent-activity",
    title: "Recent activity",
    description: "Live feed of health-check runs as they complete.",
    defaultSize: { w: 24, h: 11 },
  },
];
