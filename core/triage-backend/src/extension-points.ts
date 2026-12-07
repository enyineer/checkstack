import { createExtensionPoint, type AuthUser } from "@checkstack/backend-api";
import type { AccessRule, PluginMetadata } from "@checkstack/common";
import type {
  TriageIssueDraft,
  TriageIssueKind,
  TriageScope,
} from "@checkstack/triage-common";

// ─── Issue sources ───────────────────────────────────────────────────────────

/** Listener a source calls when its issues may have changed. */
export type TriageChangeListener = (args: { systemIds?: string[] }) => void;

/**
 * One contributor of "needs attention" issues (failing checks, open incidents,
 * breaching SLOs, ...). Registered by the OWNING domain plugin; triage imports
 * no domain package.
 *
 * The source returns issues for ALL systems from shared, durable storage
 * (state-and-scale rule): triage caches that global result once per source on
 * the shared platform cache and applies the per-principal gate centrally, so
 * every source enforces access the same way.
 */
export interface TriageIssueSource {
  /** Stable id, e.g. "healthcheck" | "incident" | "slo". Part of every issue id. */
  sourceId: string;
  /** Default kind for drafts that do not set their own. */
  kind: TriageIssueKind;
  /**
   * Global read rule of the source. Holders (and service principals) see every
   * system the source reports; others only what their team grants allow.
   */
  accessRule: AccessRule;
  /**
   * Team-scoped resource type the gate checks `gateResourceId` (default:
   * `systemId`) against. Defaults to the type derived from `accessRule`
   * (`qualifyResourceType(pluginId, resource)`), which is what the matching
   * bulk RPC's middleware uses.
   */
  resourceType?: string;
  /** Read the source's current issues for ALL systems. */
  readAll(): Promise<TriageIssueDraft[]>;
  /**
   * Register triage's change listener. Call the listener whenever the issues
   * may have changed (use {@link createTriageChangeNotifier}); triage evicts
   * the cached result and broadcasts `TRIAGE_ISSUES_CHANGED`. Without it the
   * cache TTL (15 s) bounds staleness.
   */
  subscribe?(listener: TriageChangeListener): void;
  /** Override the per-source cache TTL (ms). */
  cacheTtlMs?: number;
}

export interface TriageIssuesExtensionPoint {
  contribute(source: TriageIssueSource, pluginMetadata: PluginMetadata): void;
}

export const triageIssuesExtensionPoint =
  createExtensionPoint<TriageIssuesExtensionPoint>(
    "triage.issuesExtensionPoint",
  );

// ─── Scopes and system directory ─────────────────────────────────────────────

/**
 * Resolves the systems in one Home scope for a principal. `teams` is
 * contributed by the catalog (owner/editor grants of the caller's teams),
 * `starred` by the navigation plugin. `all` is built in.
 */
export interface TriageScopeProvider {
  scope: Exclude<TriageScope, "all">;
  /**
   * System ids in this scope for the principal, or `null` when the scope does
   * not apply to them (a user with no teams has no `teams` scope).
   */
  resolveSystemIds(args: { principal: AuthUser }): Promise<string[] | null>;
}

/** Display data for one system. */
export interface TriageSystemDescription {
  id: string;
  name: string;
  /** Resolved route to the system page. */
  href: string | null;
  ownerTeam: { id: string; name: string } | null;
}

/** Names, links and owners of systems; contributed by the catalog. */
export interface TriageSystemDirectory {
  describeSystems(args: {
    systemIds: string[];
  }): Promise<TriageSystemDescription[]>;
  /** How many systems the principal can read (for the "N systems are up" line). */
  countReadableSystems?(args: { principal: AuthUser }): Promise<number | null>;
}

export interface TriageScopeExtensionPoint {
  registerScope(
    provider: TriageScopeProvider,
    pluginMetadata: PluginMetadata,
  ): void;
  provideDirectory(
    directory: TriageSystemDirectory,
    pluginMetadata: PluginMetadata,
  ): void;
}

export const triageScopeExtensionPoint =
  createExtensionPoint<TriageScopeExtensionPoint>("triage.scopeExtensionPoint");

// ─── My tasks ────────────────────────────────────────────────────────────────

/** A task as a source reports it; triage qualifies the id with the source id. */
export interface TriageTaskDraft {
  localId: string;
  kind: string;
  title: string;
  detail?: string;
  dueAt?: string;
  href?: string;
  systemId?: string;
}

/**
 * A contributor of "My tasks" (maintenance starting soon, incidents waiting
 * for an update, failed automation runs). Tasks are per principal, so the
 * source receives the principal and enforces its own access (use
 * {@link principalGrantedRuleIds} and a {@link SystemAccessResolver}).
 */
export interface TriageTaskSource {
  sourceId: string;
  readForPrincipal(args: {
    principal: AuthUser;
    /** The principal's default-scope systems, or `null` for "all they can see". */
    systemIds: string[] | null;
  }): Promise<{ accessible: boolean; tasks: TriageTaskDraft[] }>;
}

export interface TriageTasksExtensionPoint {
  contribute(source: TriageTaskSource, pluginMetadata: PluginMetadata): void;
}

export const triageTasksExtensionPoint =
  createExtensionPoint<TriageTasksExtensionPoint>("triage.tasksExtensionPoint");

// ─── Change notifier helper ──────────────────────────────────────────────────

/**
 * A tiny in-process change notifier for a source: the domain calls `notify`
 * at its change points and passes `subscribe` on its {@link TriageIssueSource}.
 * When triage is not installed nobody subscribes, so nothing is buffered.
 */
export interface TriageChangeNotifier {
  notify(args?: { systemIds?: string[] }): void;
  subscribe(listener: TriageChangeListener): void;
}

export function createTriageChangeNotifier(): TriageChangeNotifier {
  const listeners: TriageChangeListener[] = [];
  return {
    notify: (args = {}) => {
      for (const listener of listeners) {
        try {
          listener(args);
        } catch {
          // A listener failure must never break the domain's write path.
        }
      }
    },
    subscribe: (listener) => {
      listeners.push(listener);
    },
  };
}
