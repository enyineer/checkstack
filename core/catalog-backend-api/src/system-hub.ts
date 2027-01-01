import { pluginMetadata } from "@checkstack/catalog-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import { type Hook } from "@checkstack/common";
import type { AccessRule, Text } from "@checkstack/common";
import type {
  CatalogAccessAuth,
  CatalogAccessCaller,
  SystemActivityItem,
  SystemDisplayStatus,
  SystemDownstreamItem,
  SystemFailingItem,
  SystemSituationIncident,
  SystemSituationSectionItem,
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
 *   maintenance, SLOs, anomalies, dependencies): the caller must be able to
 *   read the system (the hub procedure already enforces `catalog.system` read)
 *   AND hold the feature's read `rule` globally, OR hold a team grant on the
 *   system itself (the `parent` semantics of the domain's per-system
 *   endpoint). A contributor therefore NAMES its rule: a role with system read
 *   but without the feature rule no longer sees the feature's data through the
 *   hub.
 * - `delegated`: the contributor reads nothing through the hub itself (only a
 *   change feed), so there is nothing to gate here.
 *
 * A per-system read is always keyed by a SYSTEM id, so there is no mode that
 * checks that id against the feature's own resource type (the old `rule`
 * mode did, which 403'd team members and ignored system privacy).
 */
export type SystemHubSourceAccess =
  | { kind: "system"; rule: AccessRule }
  | { kind: "delegated" };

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

/**
 * An OPEN section a contributor adds to the situation: a titled list of
 * generic rows. This is how a new domain (a service catalog, a cost source)
 * shows its own part of a system without a catalog change; the fixed `status`,
 * `failing`, `incidents`, `maintenances` and `downstream` parts stay for the
 * built-in vocabulary.
 */
export interface SystemSituationSectionPart {
  /** Local section id; the hub qualifies it with the contributing plugin. */
  id: string;
  title: Text;
  items: SystemSituationSectionItem[];
  hiddenCount?: number;
}

/** One contributor's slice of the situation. Every field is optional. */
export interface SystemSituationPart {
  /** Open sections (see {@link SystemSituationSectionPart}). */
  sections?: SystemSituationSectionPart[];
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
  /**
   * Stable source id; surfaces in `coverage` and in activity item ids. It MUST
   * be the contributing plugin's id or start with `<pluginId>.` (verified at
   * registration, so a plugin can never squat another's source).
   */
  id: string;
  /**
   * What this source reads, in plain words as used inside a sentence ("health
   * checks", "SLOs"). The hub sends it in `coverage.sourceLabels`, and the UI
   * says "Could not read <label>." when the source fails.
   */
  label: Text;
  /**
   * Whether this source returns `downstream` entries (the "Used by" list). When
   * it fails, the hub names it in `reach.failedSources`, so that list is never
   * read as complete.
   */
  feedsReach: boolean;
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
   * `before`, at most `limit`. Item ids MUST be `${id}:${nativeId}` (the `id` of this contributor).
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
export function defineSystemHubChangeHook<T>(hook: {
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
createExtensionPoint<SystemHubExtensionPoint>({
    plugin: pluginMetadata,
    id: "systemHub",
    contributions: { register: { ids: "given" } },
    description: "Contribute a source to the system hub: the situation and recent-activity slices shown for a system.",
    since: "1.0.0",
  });
