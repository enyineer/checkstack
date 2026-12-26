import { createOwnedRegistry } from "@checkstack/backend-api";
import type {
  DashboardSnapshotReader,
  DashboardWidgetSnapshotReader,
} from "@checkstack/dashboards-backend-api";

/**
 * Snapshot readers are contributed WITH the block they serve, so they carry the
 * block's id and owner: they are stored in an owned registry that "verifies"
 * the id is in the contributor's namespace and drops with the plugin.
 */
interface ReaderOwnership {
  /** The contributing plugin; defaults to the id's own namespace (direct use in tests). */
  owner?: { pluginId: string };
  /** Namespaces that predate the plugin id (the core `dashboard.*` widgets). */
  allowedNamespaces?: readonly string[];
}

interface ReaderRecord<TReader> {
  id: string;
  reader: TReader;
}

function ownerOf({
  id,
  owner,
}: {
  id: string;
  owner?: { pluginId: string };
}): { pluginId: string } {
  return owner ?? { pluginId: id.split(".")[0] ?? id };
}

/** The snapshot readers registered on this instance, by data source id. */
export interface SnapshotReaderRegistry {
  register(
    args: {
      dataSourceId: string;
      reader: DashboardSnapshotReader;
    } & ReaderOwnership,
  ): void;
  get(dataSourceId: string): DashboardSnapshotReader | undefined;
  /** The data source ids that have a reader (what a wall screen can show). */
  dataSourceIds(): string[];
}

export function createSnapshotReaderRegistry(): SnapshotReaderRegistry {
  const readers = createOwnedRegistry<ReaderRecord<DashboardSnapshotReader>>({
    name: "dashboards.snapshotReader",
    idMode: "verify",
  });
  return {
    register({ dataSourceId, reader, owner, allowedNamespaces }) {
      readers.register({
        owner: ownerOf({ id: dataSourceId, owner }),
        definition: { id: dataSourceId, reader },
        allowedNamespaces,
      });
    },
    get: (dataSourceId) => readers.get(dataSourceId)?.reader,
    dataSourceIds: () => readers.ids().toSorted(),
  };
}

export interface WidgetSnapshotReaderRegistry {
  register(
    args: {
      widgetId: string;
      reader: DashboardWidgetSnapshotReader;
    } & ReaderOwnership,
  ): void;
  get(widgetId: string): DashboardWidgetSnapshotReader | undefined;
  widgetIds(): string[];
}

export function createWidgetSnapshotReaderRegistry(): WidgetSnapshotReaderRegistry {
  const readers = createOwnedRegistry<
    ReaderRecord<DashboardWidgetSnapshotReader>
  >({
    name: "dashboards.widgetSnapshotReader",
    idMode: "verify",
  });
  return {
    register({ widgetId, reader, owner, allowedNamespaces }) {
      readers.register({
        owner: ownerOf({ id: widgetId, owner }),
        definition: { id: widgetId, reader },
        allowedNamespaces,
      });
    },
    get: (widgetId) => readers.get(widgetId)?.reader,
    widgetIds: () => readers.ids().toSorted(),
  };
}
