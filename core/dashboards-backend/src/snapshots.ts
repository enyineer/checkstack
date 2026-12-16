import type {
  DashboardSnapshotReader,
  DashboardWidgetSnapshotReader,
} from "@checkstack/dashboards-backend-api";

/** The snapshot readers registered on this instance, by data source id. */
export interface SnapshotReaderRegistry {
  register(args: {
    dataSourceId: string;
    reader: DashboardSnapshotReader;
  }): void;
  get(dataSourceId: string): DashboardSnapshotReader | undefined;
  /** The data source ids that have a reader (what a wall screen can show). */
  dataSourceIds(): string[];
}

export function createSnapshotReaderRegistry(): SnapshotReaderRegistry {
  const readers = new Map<string, DashboardSnapshotReader>();
  return {
    register({ dataSourceId, reader }) {
      if (readers.has(dataSourceId)) {
        throw new Error(
          `Dashboard snapshot reader for ${dataSourceId} is already registered`,
        );
      }
      readers.set(dataSourceId, reader);
    },
    get: (dataSourceId) => readers.get(dataSourceId),
    dataSourceIds: () => [...readers.keys()].toSorted(),
  };
}


export interface WidgetSnapshotReaderRegistry {
  register(args: {
    widgetId: string;
    reader: DashboardWidgetSnapshotReader;
  }): void;
  get(widgetId: string): DashboardWidgetSnapshotReader | undefined;
  widgetIds(): string[];
}

export function createWidgetSnapshotReaderRegistry(): WidgetSnapshotReaderRegistry {
  const readers = new Map<string, DashboardWidgetSnapshotReader>();
  return {
    register({ widgetId, reader }) {
      if (readers.has(widgetId)) {
        throw new Error(
          `Dashboard widget snapshot reader for ${widgetId} is already registered`,
        );
      }
      readers.set(widgetId, reader);
    },
    get: (widgetId) => readers.get(widgetId),
    widgetIds: () => [...readers.keys()].toSorted(),
  };
}
