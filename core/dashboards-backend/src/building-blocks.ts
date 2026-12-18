import { createOwnedRegistry } from "@checkstack/backend-api";
import type {
  DashboardDataSourceBlock,
  DashboardSnapshotReader,
} from "@checkstack/dashboards-backend-api";
import {
  BUILTIN_VISUALIZATION_SPECS,
  DOCUMENT_VERSION_KEY,
  checkDataSourceSpec,
  migrateStoredDocument,
  stampDocumentVersion,
  type Panel,
  type DashboardDataSourceSpec,
  type DashboardWidgetSpec,
  type DataSourceQuery,
} from "@checkstack/dashboards-common";

/**
 * A stored query brought to the data source's CURRENT shape (its `$v` version
 * migrated forward); feed the result to `spec.querySchema`.
 */
export function parseStoredQuery({
  spec,
  query,
}: {
  spec: Pick<DashboardDataSourceSpec, "queryVersion" | "queryMigrations">;
  query: Record<string, unknown>;
}): Record<string, unknown> {
  return migrateStoredDocument({
    document: query,
    versioning: {
      version: spec.queryVersion,
      migrations: spec.queryMigrations,
    },
  });
}

/** A data source block erased for the registries (see {@link eraseDataSourceBlock}). */
export interface ErasedDataSourceBlock {
  spec: DashboardDataSourceSpec;
  reader?: DashboardSnapshotReader;
}

/**
 * Erase a data source block's query type for the registries, keeping every
 * part of it checked against `Q` up to here. The erased snapshot reader parses
 * the stored query with the block's own `querySchema` before calling the typed
 * reader, so the reader only ever sees a `Q`.
 */
export function eraseDataSourceBlock<Q extends DataSourceQuery>(
  block: DashboardDataSourceBlock<Q>,
): ErasedDataSourceBlock {
  const {
    snapshot,
    kind: _kind,
    aliasNamespaces: _aliasNamespaces,
    querySchema,
    requiredFields,
    ai,
    ...rest
  } = block;
  const spec: DashboardDataSourceSpec = {
    ...rest,
    querySchema,
    requiredFields: [...requiredFields],
    ai,
  };
  if (!snapshot) return { spec };
  const reader: DashboardSnapshotReader = {
    read: ({ query, ...args }) =>
      snapshot.read({
        ...args,
        query: querySchema.parse(parseStoredQuery({ spec, query })),
      }),
  };
  return { spec, reader };
}

/** Who contributes a block, and which extra id namespaces it may use. */
export interface BlockRegistrationOptions {
  /**
   * The contributing plugin. The block's id must be in its namespace (or one of
   * `allowedNamespaces`). Omitted only for a registry filled directly (tests):
   * the id's own namespace is then taken as the owner.
   */
  owner?: { pluginId: string };
  /** Namespaces that predate the plugin id (the core `dashboard.*` widgets). */
  allowedNamespaces?: readonly string[];
}

function ownerOf({
  id,
  options,
}: {
  id: string;
  options?: BlockRegistrationOptions;
}): { pluginId: string } {
  return options?.owner ?? { pluginId: id.split(".")[0] ?? id };
}

/** The data sources and widgets registered on this instance. */
export interface BuildingBlocksRegistry {
  registerDataSource(
    spec: DashboardDataSourceSpec,
    options?: BlockRegistrationOptions,
  ): void;
  registerWidget(
    spec: DashboardWidgetSpec,
    options?: BlockRegistrationOptions,
  ): void;
  dataSources(): DashboardDataSourceSpec[];
  widgets(): DashboardWidgetSpec[];
  getDataSource(id: string): DashboardDataSourceSpec | undefined;
  getWidget(id: string): DashboardWidgetSpec | undefined;
}

/**
 * Data sources (`dashboards.data-source`) and widgets (`dashboards.widget`) are
 * persisted in dashboards qualified (`<pluginId>.<id>`), so both registries
 * "verify" the contributor's namespace; a duplicate throws naming both plugins
 * and a plugin's blocks leave on uninstall.
 */
export function createBuildingBlocksRegistry(): BuildingBlocksRegistry {
  const dataSources = createOwnedRegistry<DashboardDataSourceSpec>({
    name: "dashboards.data-source",
    idMode: "verify",
    idOf: (spec) => spec.dataSourceId,
    validate: ({ definition }) => {
      const problems = checkDataSourceSpec({ spec: definition });
      if (problems.length > 0) {
        throw new Error(
          `Dashboard data source ${definition.dataSourceId} is inconsistent: ${problems.join("; ")}`,
        );
      }
    },
  });
  const widgets = createOwnedRegistry<DashboardWidgetSpec>({
    name: "dashboards.widget",
    idMode: "verify",
    idOf: (spec) => spec.widgetId,
  });
  return {
    registerDataSource(spec, options) {
      dataSources.register({
        owner: ownerOf({ id: spec.dataSourceId, options }),
        definition: spec,
        allowedNamespaces: options?.allowedNamespaces,
      });
    },
    registerWidget(spec, options) {
      widgets.register({
        owner: ownerOf({ id: spec.widgetId, options }),
        definition: spec,
        allowedNamespaces: options?.allowedNamespaces,
      });
    },
    dataSources: () => dataSources.list(),
    widgets: () => widgets.list(),
    getDataSource: (id) => dataSources.get(id),
    getWidget: (id) => widgets.get(id),
  };
}

/**
 * The core widgets (`DashboardSlot` sections rendered by the core
 * `dashboard-frontend` package, which has no backend of its own). Nothing
 * places them automatically: anyone may add them to a dashboard. Plugins with
 * a backend register their own widgets through the extension point.
 */
export const CORE_DASHBOARD_WIDGETS: DashboardWidgetSpec[] = [
  {
    widgetId: "dashboard.welcome",
    title: "Welcome",
    description:
      "Welcome tip for new users. Best as the first, full-width row of a global dashboard. The queue-lag alert and the guest sign-in card are always at the top of Home, not in this widget.",
    defaultSize: { w: 24, h: 6 },
  },
  {
    widgetId: "dashboard.system-health",
    title: "System health",
    description:
      "Fleet health overview of every system the viewer can see, with the systems that need attention. Suits a global overview dashboard.",
    defaultSize: { w: 24, h: 14 },
  },
  {
    widgetId: "dashboard.recent-activity",
    title: "Recent activity",
    description: "Live feed of health-check runs as they complete.",
    defaultSize: { w: 24, h: 11 },
  },
];

/**
 * Stamp the current schema version on every stored query and builtin
 * visualization options document that carries none. A write always comes from
 * a client built against THIS server's specs (the browser, an AI draft), so an
 * unstamped incoming document is already in the current shape; only documents
 * stored before versioning (never rewritten) stay unstamped and read as v1.
 */
export function stampPanelDocuments({
  panels,
  getDataSource,
}: {
  panels: Panel[];
  getDataSource: (id: string) => Pick<DashboardDataSourceSpec, "queryVersion"> | undefined;
}): Panel[] {
  const builtin = new Map<string, number>(
    Object.values(BUILTIN_VISUALIZATION_SPECS).map((viz) => [
      viz.visualizationId,
      viz.optionsVersion,
    ]),
  );
  return panels.map((panel) => {
    const optionsVersion = builtin.get(panel.type);
    return {
      ...panel,
      queries: panel.queries.map((query) => {
        const spec = getDataSource(query.dataSourceId);
        if (!spec || DOCUMENT_VERSION_KEY in query.query) return query;
        return {
          ...query,
          query: stampDocumentVersion({
            document: query.query,
            version: spec.queryVersion,
          }),
        };
      }),
      options:
        optionsVersion === undefined || DOCUMENT_VERSION_KEY in panel.options
          ? panel.options
          : stampDocumentVersion({
              document: panel.options,
              version: optionsVersion,
            }),
    };
  });
}
