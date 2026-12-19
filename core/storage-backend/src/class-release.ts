import { extractErrorMessage } from "@checkstack/common";
import type { StorageSizeClass } from "@checkstack/storage-common";
import { runNamespaceGc, type GcDeps } from "./gc";
import type { NamespaceRegistry } from "./namespace-registry";
import type { ObjectIndex } from "./object-index";

async function countStored({
  namespaces,
  index,
  sizeClass,
}: {
  namespaces: NamespaceRegistry;
  index: ObjectIndex;
  sizeClass: StorageSizeClass;
}): Promise<number> {
  const ids = new Set(
    namespaces
      .list()
      .filter((ns) => ns.sizeClass === sizeClass)
      .map((ns) => ns.id),
  );
  const usage = await index.usage();
  return usage
    .filter((row) => ids.has(row.namespace))
    .reduce((sum, row) => sum + row.objects, 0);
}

/**
 * How many objects a size class still holds that something references, after
 * clean-up. An administrator turning a class off is not waiting for the usual
 * grace period (which protects an object stored a moment before its feature
 * records the reference): objects no feature references are removed now, from
 * the adapter that is still selected, so only live files block turning it off.
 * A feature that cannot say what it references keeps its objects (the clean-up
 * deletes nothing then) and they keep blocking.
 */
export async function storedAfterCleanup({
  namespaces,
  index,
  gcDeps,
  sizeClass,
}: {
  namespaces: NamespaceRegistry;
  index: ObjectIndex;
  gcDeps: GcDeps;
  sizeClass: StorageSizeClass;
}): Promise<number> {
  for (const ns of namespaces.list()) {
    if (ns.sizeClass !== sizeClass) continue;
    try {
      await runNamespaceGc({ deps: gcDeps, namespace: ns.id, graceMs: 0 });
    } catch (error) {
      gcDeps.logger.warn(
        `Clean-up of ${ns.id} before turning ${sizeClass}-file storage off failed: ${extractErrorMessage(error)}`,
      );
    }
  }
  return countStored({ namespaces, index, sizeClass });
}
