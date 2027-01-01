import { inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { StatusKind } from "@checkstack/common";
import type { SystemHubContributor } from "@checkstack/catalog-backend-api";
import {
  filterCatalogIdsForCaller,
  type SystemDownstreamItem,
} from "@checkstack/catalog-common";
import { dependencyAccess } from "@checkstack/dependency-common";
import * as schema from "./schema";

export const DEPENDENCY_HUB_SOURCE_ID = "dependency";

/** How many hops of downstream reach the hub walks. */
export const MAX_DOWNSTREAM_DEPTH = 3;
/** Upper bound on systems collected (keeps the walk and lookups bounded). */
export const MAX_DOWNSTREAM_SYSTEMS = 100;

type Edge = { sourceSystemId: string; targetSystemId: string };

/**
 * Pure: breadth-first downstream reach. An edge `source -> target` means the
 * source depends on the target, so a system's downstream are the SOURCES of
 * edges that target it. Returns each reached system with its shortest depth.
 */
export function walkDownstream({
  systemId,
  edgesTargeting,
  maxDepth = MAX_DOWNSTREAM_DEPTH,
  maxSystems = MAX_DOWNSTREAM_SYSTEMS,
}: {
  systemId: string;
  /** Edges whose target is in the frontier (one batched query per hop). */
  edgesTargeting: (targets: string[]) => Promise<Edge[]>;
  maxDepth?: number;
  maxSystems?: number;
}): Promise<Map<string, number>> {
  const depthById = new Map<string, number>();
  const walk = async (frontier: string[], depth: number): Promise<void> => {
    if (frontier.length === 0 || depth > maxDepth) return;
    const edges = await edgesTargeting(frontier);
    const next: string[] = [];
    for (const edge of edges) {
      const id = edge.sourceSystemId;
      if (id === systemId || depthById.has(id)) continue;
      if (depthById.size >= maxSystems) break;
      depthById.set(id, depth);
      next.push(id);
    }
    await walk(next, depth + 1);
  };
  return walk([systemId], 1).then(() => depthById);
}

/**
 * Pure: readable downstream items plus the count the caller may not see.
 */
export function buildDownstream({
  depthById,
  readable,
  names,
  statuses,
}: {
  depthById: Map<string, number>;
  readable: Set<string>;
  names: Map<string, string>;
  statuses: Map<string, StatusKind>;
}): { items: SystemDownstreamItem[]; hiddenCount: number } {
  const items: SystemDownstreamItem[] = [];
  let hiddenCount = 0;
  for (const [systemId, depth] of depthById) {
    const name = names.get(systemId);
    if (!readable.has(systemId) || name === undefined) {
      hiddenCount += 1;
      continue;
    }
    items.push({
      systemId,
      name,
      status: statuses.get(systemId) ?? "nodata",
      since: null,
      depth,
    });
  }
  return { items, hiddenCount };
}

/**
 * The dependency plugin's system hub contributor: who depends on this system
 * (transitively, up to {@link MAX_DOWNSTREAM_DEPTH} hops) and how they are
 * doing. Gated like `dependency.listSystemDependencies` (`dependency.read` for this
 * system, idParam semantics); each downstream system is shown only when the
 * caller may read it, the rest are counted in `hiddenCount`.
 */
export function createDependencyHubContributor({
  db,
  resolveNames,
  resolveStatuses,
}: {
  db: SafeDatabase<typeof schema>;
  /** Display names for system ids (trusted lookup; filtered afterwards). */
  resolveNames: (systemIds: string[]) => Promise<Map<string, string>>;
  /**
   * Measured check health per system id (the environment slice when
   * `environmentId` is set, else the rollup); missing = no data. Health only:
   * the hub overlays the triage verdict, this never reads triage.
   */
  resolveStatuses: (args: {
    systemIds: string[];
    environmentId: string | null;
  }) => Promise<Map<string, StatusKind>>;
}): SystemHubContributor {
  return {
    id: DEPENDENCY_HUB_SOURCE_ID,
    label: "dependencies",
    feedsReach: true,
    // The per-system dependency endpoints are `parent` on catalog.system.
    access: { kind: "system", rule: dependencyAccess.dependency.read },
    readSituation: async ({ systemId, environmentId, user, auth }) => {
      const depthById = await walkDownstream({
        systemId,
        edgesTargeting: (targets) =>
          db
            .select({
              sourceSystemId: schema.dependencies.sourceSystemId,
              targetSystemId: schema.dependencies.targetSystemId,
            })
            .from(schema.dependencies)
            .where(inArray(schema.dependencies.targetSystemId, targets)),
      });
      const ids = [...depthById.keys()];
      if (ids.length === 0) {
        return {
          accessible: true,
          value: { downstream: { items: [], hiddenCount: 0 } },
        };
      }
      const readable = await filterCatalogIdsForCaller({
        user,
        auth,
        kind: "system",
        ids,
      });
      const readableIds = ids.filter((id) => readable.has(id));
      const [names, statuses] = await Promise.all([
        readableIds.length > 0 ? resolveNames(readableIds) : new Map(),
        readableIds.length > 0
          ? resolveStatuses({ systemIds: readableIds, environmentId })
          : new Map(),
      ]);
      return {
        accessible: true,
        value: {
          downstream: buildDownstream({ depthById, readable, names, statuses }),
        },
      };
    },
  };
}
