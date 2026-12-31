import { ORPCError } from "@orpc/server";
import {
  filterCatalogIdsForCaller,
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "@checkstack/catalog-common";

/**
 * Handler-enforced read scope of the anomaly feed (pinned by
 * `read-access.test.ts`). Anomalies are system-attached data, so on top of the
 * `anomaly.anomaly_feed.read` rule (enforced globally by the contract) a caller
 * may only see anomalies of systems they can READ: a team-private system is
 * hidden from global-rule holders who are not on a granted team, and a
 * team-only member sees exactly the systems their grants cover.
 *
 * The anomaly feed has no grants of its own, so no declarative
 * `instanceAccess` mode can express this (the list outputs carry no top-level
 * id for `listFilter`); the contracts carry an `accessNote` for it.
 */

/**
 * The system ids a feed read may cover, or `undefined` for "no restriction".
 *
 * - `requested` given: the requested ids the caller can read.
 * - `requested` omitted: every system that has anomalies, narrowed to the
 *   readable ones; `undefined` when the caller can read ALL of them, so the
 *   unrestricted (shared, cacheable) query is used for the common case.
 * - service callers are trusted.
 *
 * An auth error is thrown: an empty scope would read as "no anomalies".
 */
export async function resolveAnomalySystemScope({
  user,
  auth,
  requested,
  listAllSystemIds,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  requested: string[] | undefined;
  /** Distinct system ids that have anomaly rows. */
  listAllSystemIds: () => Promise<string[]>;
}): Promise<string[] | undefined> {
  if (user?.type === "service") return requested;
  const candidates = requested ?? (await listAllSystemIds());
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: candidates,
  });
  const scoped = [...new Set(candidates)].filter((id) => readable.has(id));
  if (requested === undefined && scoped.length === new Set(candidates).size) {
    return undefined;
  }
  return scoped;
}

/**
 * The systems among `systemIds` whose anomaly-rule parts (per-system
 * exceptions, open anomaly counts) `listAnomalyRules` may show the caller, or
 * `undefined` for "no restriction" (a service, or every system readable).
 * Throws on an auth error like {@link resolveAnomalySystemScope}.
 */
export async function resolveAnomalyRuleSystemScope({
  user,
  auth,
  systemIds,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  systemIds: string[];
}): Promise<ReadonlySet<string> | undefined> {
  const scoped = await resolveAnomalySystemScope({
    user,
    auth,
    requested: undefined,
    listAllSystemIds: async () => systemIds,
  });
  return scoped === undefined ? undefined : new Set(scoped);
}

/** Throws FORBIDDEN unless the caller may read `systemId`. */
export async function assertAnomalySystemReadable({
  user,
  auth,
  systemId,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  systemId: string;
}): Promise<void> {
  if (user?.type === "service") return;
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: [systemId],
  });
  if (!readable.has(systemId)) {
    throw new ORPCError("FORBIDDEN", {
      message: "Access denied to this system.",
      data: { systemId },
    });
  }
}
