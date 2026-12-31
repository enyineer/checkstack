import type { ExtensionPoint, ServiceRef } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { parseQualifiedId, type PluginMetadata } from "@checkstack/common";
import { PluginRuleError } from "@checkstack/common/host";

/** One step of a dependency cycle: `plugin` needs `needs` of the next plugin. */
export interface CycleStep {
  pluginId: string;
  /** What it needs of the next plugin in the cycle. */
  needs: string;
}

/** Plugins whose service dependencies form a circle. */
export class PluginCycleError extends PluginRuleError {
  readonly cycle: readonly CycleStep[];

  constructor({ cycle }: { cycle: readonly CycleStep[] }) {
    const path = [
      ...cycle.map(({ pluginId, needs }) => `${pluginId} (needs ${needs})`),
      cycle[0]?.pluginId,
    ].join(" -> ");
    super({
      code: "CSP113",
      message:
        `Plugins depend on each other: ${path}. ` +
        `Declare one of the calls under registerInit({ clients }), or resolve the service later with env.getService(ref).`,
    });
    this.name = "PluginCycleError";
    this.cycle = cycle;
  }
}

const reasonKey = ({
  provider,
  consumer,
}: {
  provider: string;
  consumer: string;
}): string => `${provider}\u0000${consumer}`;

/**
 * Topologically sorts plugins based on their dependencies.
 * Pure function - no class dependencies.
 */
export function sortPlugins({
  pendingInits,
  providedBy,
  logger,
  softEdges = [],
}: {
  pendingInits: {
    metadata: PluginMetadata;
    deps: Record<string, ServiceRef<unknown>>;
    /** Extension points the plugin declared it contributes to. */
    contributes?: ExtensionPoint<unknown>[];
  }[];
  providedBy: Map<string, string>;
  logger: Logger;
  /**
   * Ordering wishes that yield to the hard service dependencies: the plugin
   * clients a plugin declares (`registerInit({ clients })`). An edge that would
   * close a cycle is dropped, since a client is only used at call time.
   */
  softEdges?: ReadonlyArray<{ consumer: string; provider: string }>;
}): string[] {
  logger.debug("🔄 Calculating initialization order...");

  const inDegree = new Map<string, number>();
  const graph = new Map<string, string[]>();
  /** Why `consumer` waits for `provider`, for the message about a cycle. */
  const reasons = new Map<string, string>();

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

  const addEdge = ({
    from,
    to,
    reason,
  }: {
    from: string;
    to: string;
    reason: string;
  }) => {
    // A plugin that provides a service but declares no init is up as soon as
    // it registered: there is nothing to wait for.
    const dependents = graph.get(from);
    if (!dependents || dependents.includes(to)) return;
    dependents.push(to);
    reasons.set(reasonKey({ provider: from, consumer: to }), reason);
    inDegree.set(to, (inDegree.get(to) || 0) + 1);
  };

  // Build dependency graph
  for (const p of pendingInits) {
    const consumerId = p.metadata.pluginId;
    for (const [, ref] of Object.entries(p.deps)) {
      const serviceId = ref.id;
      // A service registered from the provider's own `init` is not known yet;
      // its id names the plugin that will provide it.
      const providerId =
        providedBy.get(serviceId) ?? parseQualifiedId({ id: serviceId })?.pluginId;

      if (providerId && providerId !== consumerId) {
        addEdge({
          from: providerId,
          to: consumerId,
          reason: `service '${serviceId}'`,
        });
      }

      // A consumer of a service waits for everything contributed to an
      // extension point that settles before that service's consumers.
      for (const contributorId of contributorsByService.get(serviceId) ?? []) {
        if (contributorId !== consumerId) {
          addEdge({
            from: contributorId,
            to: consumerId,
            reason: `the contributions to service '${serviceId}'`,
          });
        }
      }
    }
  }

  // Soft edges (plugin clients): add each one unless the consumer already
  // leads to the provider, which would make the new edge close a cycle.
  const leadsTo = ({ from, to }: { from: string; to: string }): boolean => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === to) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      stack.push(...(graph.get(current) ?? []));
    }
    return false;
  };
  for (const { consumer, provider } of softEdges) {
    if (!graph.has(provider) || !graph.has(consumer)) continue;
    if (graph.get(provider)!.includes(consumer)) continue;
    if (leadsTo({ from: consumer, to: provider })) {
      logger.debug(
        `   -> Skipped ordering '${provider}' before '${consumer}' (a client edge that would close a cycle)`,
      );
      continue;
    }
    graph.get(provider)!.push(consumer);
    inDegree.set(consumer, (inDegree.get(consumer) || 0) + 1);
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
    throw new PluginCycleError({
      cycle: findCycle({
        nodes: [...inDegree.entries()]
          .filter(([, count]) => count > 0)
          .map(([id]) => id),
        graph,
        needsOf: (edge) => reasons.get(reasonKey(edge)) ?? "its client",
      }),
    });
  }

  return sortedIds;
}

/** One cycle among the plugins the sort could not place, in dependency order. */
function findCycle({
  nodes,
  graph,
  needsOf,
}: {
  nodes: readonly string[];
  /** provider -> its consumers. */
  graph: ReadonlyMap<string, readonly string[]>;
  needsOf: (edge: { provider: string; consumer: string }) => string;
}): CycleStep[] {
  const stuck = new Set(nodes);
  const providerOf = (consumer: string): string | undefined =>
    nodes.find((provider) => stuck.has(provider) && graph.get(provider)?.includes(consumer));
  // Every stuck plugin waits for another stuck one, so following providers
  // must come back to a plugin already seen.
  const path: string[] = [];
  let current: string | undefined = nodes[0];
  while (current !== undefined && !path.includes(current)) {
    path.push(current);
    current = providerOf(current);
  }
  if (current === undefined) return [];
  const loop = path.slice(path.indexOf(current));
  return loop.map((consumer, index) => ({
    pluginId: consumer,
    needs: needsOf({ provider: loop[(index + 1) % loop.length]!, consumer }),
  }));
}
