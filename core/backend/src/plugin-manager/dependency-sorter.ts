import type {
  ExtensionPoint,
  ServiceRef,
  Logger,
} from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";

/**
 * Topologically sorts plugins based on their dependencies.
 * Pure function - no class dependencies.
 */
export function sortPlugins({
  pendingInits,
  providedBy,
  logger,
}: {
  pendingInits: {
    metadata: PluginMetadata;
    deps: Record<string, ServiceRef<unknown>>;
    /** Extension points the plugin declared it contributes to. */
    contributes?: ExtensionPoint<unknown>[];
  }[];
  providedBy: Map<string, string>;
  logger: Logger;
}): string[] {
  logger.debug("🔄 Calculating initialization order...");

  const inDegree = new Map<string, number>();
  const graph = new Map<string, string[]>();

  for (const p of pendingInits) {
    inDegree.set(p.metadata.pluginId, 0);
    graph.set(p.metadata.pluginId, []);
  }

  // Contributors of an extension point that must settle before the consumers
  // of the services it names (queue and cache backends before the managers'
  // consumers): serviceId -> plugin ids that declared `contributes`.
  const contributorsByService = new Map<string, Set<string>>();
  for (const p of pendingInits) {
    for (const point of p.contributes ?? []) {
      for (const service of point.initBeforeConsumersOf ?? []) {
        const set = contributorsByService.get(service.id) ?? new Set<string>();
        set.add(p.metadata.pluginId);
        contributorsByService.set(service.id, set);
      }
    }
  }

  const addEdge = ({ from, to }: { from: string; to: string }) => {
    if (!graph.has(from)) graph.set(from, []);
    if (graph.get(from)!.includes(to)) return;
    graph.get(from)!.push(to);
    inDegree.set(to, (inDegree.get(to) || 0) + 1);
  };

  // Build dependency graph
  for (const p of pendingInits) {
    const consumerId = p.metadata.pluginId;
    for (const [, ref] of Object.entries(p.deps)) {
      const serviceId = ref.id;
      const providerId = providedBy.get(serviceId);

      if (providerId && providerId !== consumerId) {
        if (!graph.has(providerId)) {
          graph.set(providerId, []);
        }
        graph.get(providerId)!.push(consumerId);
        inDegree.set(consumerId, (inDegree.get(consumerId) || 0) + 1);
      }

      // A consumer of a service waits for everything contributed to an
      // extension point that settles before that service's consumers.
      for (const contributorId of contributorsByService.get(serviceId) ?? []) {
        if (contributorId !== consumerId) {
          addEdge({ from: contributorId, to: consumerId });
        }
      }
    }
  }

  const queue: string[] = [];
  for (const [id, count] of inDegree.entries()) {
    if (count === 0) {
      queue.push(id);
    }
  }

  const sortedIds: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    sortedIds.push(u);

    const dependents = graph.get(u) || [];
    for (const v of dependents) {
      inDegree.set(v, inDegree.get(v)! - 1);
      if (inDegree.get(v) === 0) {
        queue.push(v);
      }
    }
  }

  if (sortedIds.length !== pendingInits.length) {
    throw new Error("Circular dependency detected");
  }

  return sortedIds;
}
