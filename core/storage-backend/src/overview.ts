import { toJsonSchema } from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import type { RegisteredStorageAdapter } from "@checkstack/storage-backend-api";
import {
  STORAGE_SIZE_CLASSES,
  humanizeNamespaceId,
  type AdapterInfo,
  type NamespaceInfo,
  type StorageOverview,
} from "@checkstack/storage-common";
import type { AdapterConfigStore } from "./adapter-config";
import type { AdapterRegistry } from "./adapter-registry";
import type { GcStateStore } from "./gc";
import type { MoveStore } from "./move-store";
import type { NamespaceRegistry } from "./namespace-registry";
import type { ObjectIndex } from "./object-index";
import { loadVisibility, type PodReportStore } from "./visibility";

/** One adapter as the library lists it (settings redacted, never a secret). */
export async function describeAdapter({
  adapter,
  configs,
}: {
  adapter: RegisteredStorageAdapter;
  configs: AdapterConfigStore;
}): Promise<AdapterInfo> {
  const config = await configs.view({ adapterId: adapter.id });
  return {
    id: adapter.id,
    displayName: resolveText(adapter.label),
    description: resolveText(adapter.description),
    sizeClasses: [...adapter.sizeClasses],
    capabilities: adapter.capabilities,
    requirements: adapter.requirements.map((line) => resolveText(line)),
    pros: adapter.pros.map((line) => resolveText(line)),
    cons: adapter.cons.map((line) => resolveText(line)),
    configSchema: toJsonSchema(adapter.config.schema) as Record<
      string,
      unknown
    >,
    ...(config ? { config } : {}),
    storedSecretFields: await configs.storedSecretFields({ adapterId: adapter.id }),
    configured: await configs.isConfigured({ adapterId: adapter.id }),
  };
}

/** Everything the Storage page loads, in one read. */
export async function buildOverview({
  registry,
  configs,
  namespaces,
  index,
  moves,
  gcState,
  reports,
  podId,
}: {
  registry: AdapterRegistry;
  configs: AdapterConfigStore;
  namespaces: NamespaceRegistry;
  index: ObjectIndex;
  moves: MoveStore;
  gcState: GcStateStore;
  reports: PodReportStore;
  podId: string;
}): Promise<StorageOverview> {
  const [classes, adapters, usage, gc, moveStates, visibility] =
    await Promise.all([
      Promise.all(
        STORAGE_SIZE_CLASSES.map((sizeClass) =>
          configs.classSelection({ sizeClass }),
        ),
      ),
      Promise.all(
        registry.list().map((adapter) => describeAdapter({ adapter, configs })),
      ),
      index.usage(),
      gcState.all(),
      Promise.all(
        STORAGE_SIZE_CLASSES.map((sizeClass) => moves.get({ sizeClass })),
      ),
      loadVisibility({ registry, configs, reports, thisPodId: podId }),
    ]);

  const activeByClass = new Map(classes.map((c) => [c.sizeClass, c.adapterId]));
  const namespaceInfos: NamespaceInfo[] = namespaces
    .list()
    .map((definition) => {
      const rows = usage.filter((row) => row.namespace === definition.id);
      return {
        id: definition.id,
        title:
          definition.label === undefined
            ? humanizeNamespaceId({ id: definition.id })
            : resolveText(definition.label),
        sizeClass: definition.sizeClass,
        description: resolveText(definition.description),
        activeAdapterId: activeByClass.get(definition.sizeClass) ?? null,
        objects: rows.reduce((sum, row) => sum + row.objects, 0),
        bytes: rows.reduce((sum, row) => sum + row.bytes, 0),
        byAdapter: rows.map((row) => ({
          adapterId: row.adapterId,
          objects: row.objects,
          bytes: row.bytes,
        })),
        gc: gc.get(definition.id) ?? {
          lastRunAt: null,
          lastDeleted: 0,
          lastBytesReclaimed: 0,
          totalBytesReclaimed: 0,
        },
        gcAvailable: definition.listReferenced !== undefined,
      };
    });

  return {
    classes,
    adapters,
    namespaces: namespaceInfos,
    moves: moveStates,
    visibility,
  };
}
