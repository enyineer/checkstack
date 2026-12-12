import {
  filterCatalogIdsForCaller,
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "@checkstack/catalog-common";

/**
 * Handler-enforced dependency-edge authorization that no declarative
 * `instanceAccess` mode can express. Pinned by `edge-access.test.ts`.
 *
 * 1. update / delete are authorized (parent) by MANAGE on the
 *    caller-supplied `systemId`, but act on the edge `id`. The edge MUST belong
 *    to that system as its SOURCE, or a manager of system A could edit any edge
 *    by pairing its id with A (IDOR).
 * 2. create is authorized by MANAGE on the source system; the TARGET must at
 *    least be READABLE by the caller so an edge cannot be pointed at (and thus
 *    reveal the health of) a system the caller cannot see.
 * 3. edge lists only include edges whose endpoints the caller can read, so the
 *    graph never discloses team-private system ids.
 */

/** Whether an existing edge may be acted on under the authorized `systemId`. */
export function edgeBelongsToSystem({
  edge,
  systemId,
}: {
  edge: { sourceSystemId: string };
  systemId: string;
}): boolean {
  return edge.sourceSystemId === systemId;
}

/**
 * Keep edges whose endpoints are all readable. `requireBoth: false` is used
 * for a per-system list where the anchor system is already authorized by the
 * contract, so only the OTHER endpoint needs checking.
 */
export function filterEdgesToReadable<
  T extends { sourceSystemId: string; targetSystemId: string },
>({
  edges,
  readable,
  anchorSystemId,
}: {
  edges: T[];
  readable: ReadonlySet<string>;
  /** An endpoint already authorized by the procedure's own gate. */
  anchorSystemId?: string;
}): T[] {
  const ok = (id: string) => id === anchorSystemId || readable.has(id);
  return edges.filter((e) => ok(e.sourceSystemId) && ok(e.targetSystemId));
}

/** Resolve the caller-readable subset of the edges' endpoint systems. */
export async function readableEndpointIds({
  user,
  auth,
  edges,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  edges: Array<{ sourceSystemId: string; targetSystemId: string }>;
}): Promise<Set<string>> {
  return filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: edges.flatMap((e) => [e.sourceSystemId, e.targetSystemId]),
  });
}

/**
 * The edges a caller may derive dependency WARNINGS from: both endpoints
 * readable. Warnings are evaluated over this subset only, so an upstream the
 * caller cannot read never shows up in `affectedUpstreams` (its name would
 * leak) and never drives the derived state (its health would leak). One
 * batched readability check over every endpoint.
 */
export async function edgesVisibleToCaller<
  T extends { sourceSystemId: string; targetSystemId: string },
>({
  user,
  auth,
  edges,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  edges: T[];
}): Promise<T[]> {
  const readable = await readableEndpointIds({ user, auth, edges });
  return filterEdgesToReadable({ edges, readable });
}

/** Whether the caller may READ the target system of a new edge. */
export async function canReadTargetSystem({
  user,
  auth,
  targetSystemId,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  targetSystemId: string;
}): Promise<boolean> {
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: [targetSystemId],
  });
  return readable.has(targetSystemId);
}

/** Outcome of the target-system gate of a new edge. */
export type TargetSystemVerdict = "ok" | "not-found" | "forbidden";

/**
 * The target-system gate of `createDependency`. An edge inherits team access
 * through BOTH of its systems (configuration kind: changing it needs the Editor
 * role on every one), so the creator must be able to MANAGE the target, not
 * just see it, or they would create an edge they cannot edit afterwards. The
 * source is already gated by the contract's `parent` (manage).
 *
 * - target not readable by the caller: `not-found` (no oracle for hidden ids)
 * - readable but not manageable: `forbidden`
 */
export async function authorizeTargetSystem({
  user,
  auth,
  targetSystemId,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  targetSystemId: string;
}): Promise<TargetSystemVerdict> {
  if (!(await canReadTargetSystem({ user, auth, targetSystemId }))) {
    return "not-found";
  }
  const manageable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    action: "manage",
    ids: [targetSystemId],
  });
  return manageable.has(targetSystemId) ? "ok" : "forbidden";
}
