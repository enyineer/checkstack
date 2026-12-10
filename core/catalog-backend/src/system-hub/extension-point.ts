import { createExtensionPoint, type Hook } from "@checkstack/backend-api";
import type { AccessRule } from "@checkstack/common";
import type {
  CatalogAccessAuth,
  CatalogAccessCaller,
  SystemActivityItem,
  SystemDisplayStatus,
  SystemDownstreamItem,
  SystemFailingItem,
  SystemSituationIncident,
  SystemSituationMaintenance,
} from "@checkstack/catalog-common";

/**
 * The system hub's backend contract.
 *
 * catalog OWNS the per-system aggregate (`catalog.getSystemSituation`,
 * `catalog.getSystemActivity`); each DOMAIN plugin that knows something about a
 * system (health checks, incidents, maintenance, dependencies, SLOs, anomalies)
 * contributes ONE {@link SystemHubContributor} from its own backend. catalog
 * imports none of them - they import catalog-backend (domain -> domain anchor,
 * the same direction they already use for `CATALOG_SYSTEM_ENTITY_KIND`).
 *
 * Platform data (status pages, automation runs, GitOps syncs) is NOT
 * contributed here: catalog-backend reads it itself through those platforms'
 * contracts, with the caller's own permissions.
 */

/**
 * How the hub decides whether the caller may read a source for one system.
 *
 * - `system`: the source is a system-attached child (health, incidents,
 *   maintenance, SLOs, anomalies): the caller must be able to read the system
 *   (the hub procedure already enforces `catalog.system` read) AND hold the
 *   feature's read `rule` globally, OR hold a team grant on the system itself
 *   (the `parent` semantics of the domain's per-system endpoint). A
 *   contributor therefore NAMES its rule: a role with system read but without
 *   the feature rule no longer sees the feature's data through the hub.
 * - `delegated`: the contributor reads nothing through the hub itself (only a
 *   change feed), so there is nothing to gate here.
 * - `rule`: the caller must hold `rule` for this system: globally, or via a
 *   team grant on the rule's resource type keyed by the system id (the
 *   `instanceAccess.idParam: "systemId"` semantics of e.g.
 *   `dependency.listSystemDependencies`). Anonymous callers need the rule in the
 *   anonymous role and a non-private system.
 */
export type SystemHubSourceAccess =
  | { kind: "system"; rule: AccessRule }
  | { kind: "delegated" }
  | { kind: "rule"; rule: AccessRule };

/** What every contributor read receives. */
export interface SystemHubReadContext {
  systemId: string;
  /** The caller. `undefined` = anonymous. */
  user: CatalogAccessCaller;
  /** Auth service slice, for contributor-side finer gating (e.g. names). */
  auth: CatalogAccessAuth;
}

/** The environment-scoped status a contributor reports. */
export interface SystemHubStatusPart {
  status: SystemDisplayStatus;
  /** When the system entered `status`; null = unknown. */
  since: Date | null;
  /** Environment `since` refers to; null = env-less / rollup. */
  sinceEnvironmentId: string | null;
  environments: Array<{ environmentId: string; status: SystemDisplayStatus }>;
  /**
   * Issue-level statuses with their scope, for a dedicated status source
   * (triage). The merge folds them into every environment's status
   * (`resolveEnvironmentStatus`), so an environment-less major incident turns
   * every environment down. `environmentId: null` = the whole system.
   */
  scopedStatuses?: Array<{
    environmentId: string | null;
    status: SystemDisplayStatus | null;
  }>;
}

/** One contributor's slice of the situation. Every field is optional. */
export interface SystemSituationPart {
  status?: SystemHubStatusPart;
  failing?: SystemFailingItem[];
  incidents?: SystemSituationIncident[];
  maintenances?: SystemSituationMaintenance[];
  downstream?: { items: SystemDownstreamItem[]; hiddenCount: number };
}

/**
 * A contributor reply. `accessible: false` = the caller may not read this
 * source (reported in `coverage.inaccessibleSources`, never as "clear").
 */
export type SystemHubResult<T> =
  | { accessible: false }
  | { accessible: true; value: T };

/**
 * Re-emit `catalog.system.situation_changed` for the systems a hook payload
 * names. catalog-backend subscribes to each hook once (work-queue, so ONE pod
 * broadcasts per event).
 */
export interface SystemHubChangeHook<T = unknown> {
  hook: Hook<T>;
  systemIds: (payload: T) => string[];
}

export interface SystemHubContributor {
  /** Stable source id, e.g. `"healthcheck"`; surfaces in `coverage`. */
  sourceId: string;
  /** How the hub gates this source (see {@link SystemHubSourceAccess}). */
  access: SystemHubSourceAccess;
  /**
   * Situation slice for one system. MUST read shared, durable storage (the
   * answer is the same on every pod) and be an indexed per-system query, never
   * a list fan-out. Runs under a per-source timeout; a throw or timeout lands
   * in `coverage.failedSources` and never fails the whole read.
   */
  readSituation?(
    context: SystemHubReadContext & { environmentId: string | null },
  ): Promise<SystemHubResult<SystemSituationPart>>;
  /**
   * Recent-changes entries for one system, newest first, strictly older than
   * `before`, at most `limit`. Item ids MUST be `${sourceId}:${nativeId}`.
   */
  readActivity?(
    context: SystemHubReadContext & { before: Date; limit: number },
  ): Promise<SystemHubResult<SystemActivityItem[]>>;
  /** Hooks that change this source's slice for some systems. */
  changeHooks?: SystemHubChangeHook[];
}

/**
 * Build a typed {@link SystemHubChangeHook} (keeps `payload` typed at the call
 * site while the contributor stores the erased form).
 */
export function systemHubChangeHook<T>(hook: {
  hook: Hook<T>;
  systemIds: (payload: T) => string[];
}): SystemHubChangeHook {
  return hook as SystemHubChangeHook;
}

export interface SystemHubExtensionPoint {
  register(contributor: SystemHubContributor): void;
}

/**
 * Contribute a source to the system hub: the situation and recent-activity
 * slices shown for a system.
 */
export const systemHubExtensionPoint =
  createExtensionPoint<SystemHubExtensionPoint>("catalog.systemHub");
