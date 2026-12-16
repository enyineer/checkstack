import { createExtensionPoint, type AuthUser } from "@checkstack/backend-api";
import type {
  AccessRule,
  StatusKind,
} from "@checkstack/common";
import type {
  TriageCreatorIssueReader,
  TriageIssueDraft,
  TriageIssueKindDefinition,
  TriageScope,
  WallLinkScope,
  WallLinkView,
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
  /**
   * Human title of the source ("Health checks", "Dependency problems"), shown
   * when the caller cannot read it ("Not checked: Dependency problems").
   * Defaults to a readable form of `sourceId`.
   */
  title?: string;
  /**
   * The kind this source reports (from `defineTriageIssueKind`): its words and
   * how it interacts with other kinds on a system (`demotes`, `absorbs`).
   * Drafts that do not set their own kind get this one.
   */
  kind: TriageIssueKindDefinition;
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
  /**
   * Early signals: conditions that are NOT issues yet (an unconfirmed anomaly
   * that never notifies) but that a responder may want to review. They are
   * never listed or folded; triage only counts the systems that have one, in
   * the caller's scope and under this source's gate, and returns the count with
   * `href` as `getIssues.earlySignals`.
   */
  earlySignals?: TriageEarlySignals;
}

/** The early-signal half of an issue source (see {@link TriageIssueSource.earlySignals}). */
export interface TriageEarlySignals {
  /**
   * Every current early signal for ALL systems, from shared durable storage.
   * Only `systemId` and `environmentId` are read; cached once per source on the
   * shared platform cache like the issue drafts.
   */
  readAll(): Promise<TriageIssueDraft[]>;
  /**
   * Where "Review" goes for these systems (the signals in scope), or `null`
   * when the contributor has no page for them.
   */
  href(args: { systemIds: readonly string[] }): string | null;
}

export interface TriageIssuesExtensionPoint {
  register(source: TriageIssueSource): void;
}

/**
 * Contribute a source of current issues to triage, read for all systems and
 * gated per source.
 */
export const triageIssuesExtensionPoint =
  createExtensionPoint<TriageIssuesExtensionPoint>(
    "triage.issues",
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
  /**
   * `owner` when `ownerTeam` owns the system, `editor` when no team owns it
   * and `ownerTeam` is an editor team instead. Absent means `owner`.
   */
  ownerSource?: "owner" | "editor" | null;
}

/** Names, links and owners of systems; contributed by the catalog. */
export interface TriageSystemDirectory {
  /**
   * Path of the page that lists systems and can filter them by coverage gap
   * (`?coverage=<gapId>&scope=...`). Triage builds every coverage-gap link
   * from it, so contributors name no route. Without it a gap has no link.
   */
  systemsListHref?: string;
  describeSystems(args: {
    systemIds: string[];
  }): Promise<TriageSystemDescription[]>;
  /** How many systems the principal can read (for the "N systems are up" line). */
  countReadableSystems?(args: { principal: AuthUser }): Promise<number | null>;
  /**
   * Ids of every system the principal can read (the wall's "All" scope and the
   * wall-link create gate), or `null` when the principal cannot read systems.
   */
  listReadableSystemIds?(args: {
    principal: AuthUser;
  }): Promise<string[] | null>;
  /**
   * Ids of the systems that exist in `environmentId`: those assigned to it plus
   * systems assigned to no environment (they apply everywhere, like an
   * environment-less issue). Lets the "My tasks" strip honour the top-bar
   * environment. Leave unset when the directory has no environments.
   */
  listSystemIdsInEnvironment?(args: {
    environmentId: string;
  }): Promise<string[]>;
  /** Systems the given teams own or edit (a wall link's frozen team scope). */
  listSystemIdsForTeams?(args: { teamIds: string[] }): Promise<string[]>;
  /**
   * Search the NAMES of the given systems (case-insensitive substring, sorted
   * by name), one page at a time. Lets the wall-link picker page through a
   * large catalog without describing every system.
   */
  searchSystemNames?(args: {
    systemIds: string[];
    query: string;
    limit: number;
    offset: number;
  }): Promise<{ systems: Array<{ id: string; name: string }>; total: number }>;
  /**
   * Register a listener for the deletion of a system. The owner calls it ONCE
   * per cluster per deletion (work-queue delivery), so triage can drop the
   * acknowledgement and snoozes of a system that no longer exists.
   */
  onSystemDeleted?(
    listener: (args: { systemId: string }) => Promise<void>,
  ): void;
}

export interface TriageScopeExtensionPoint {
  register(provider: TriageScopeProvider): void;
  provideDirectory(directory: TriageSystemDirectory): void;
}

/**
 * Supply the system scope and directory triage uses to resolve which systems
 * a principal sees.
 */
export const triageScopeExtensionPoint =
  createExtensionPoint<TriageScopeExtensionPoint>("triage.scope");

// ─── Wall timelines ──────────────────────────────────────────────────────────

/** The time window of a wall's heartbeat strips. */
export interface TriageTimelineWindow {
  from: Date;
  to: Date;
  buckets: number;
}

/** One system's strip from one provider. */
export interface TriageTimeline {
  /** Exactly `window.buckets` entries, oldest first; `null` = nothing known. */
  buckets: Array<StatusKind | null>;
  /** Start of the next maintenance within a day (ISO), if the provider knows one. */
  nextMaintenanceAt?: string | null;
}

/**
 * A contributor of per-system status strips for the wall screen (health
 * checks contribute run history, maintenance contributes its windows).
 * Registered by the OWNING domain plugin; triage merges the strips (a
 * maintenance bucket wins, otherwise the worst status) and gates each provider
 * per principal on `accessRule` exactly like an issue source.
 */
export interface TriageTimelineProvider {
  sourceId: string;
  accessRule: AccessRule;
  /** Team-scoped type the gate checks system ids against (default: from `accessRule`). */
  resourceType?: string;
  /** Read strips for `systemIds` (already gated) from shared, durable storage. */
  readTimelines(args: {
    systemIds: string[];
    window: TriageTimelineWindow;
    environmentId: string | null;
    now: Date;
  }): Promise<Record<string, TriageTimeline>>;
}

export interface TriageTimelineExtensionPoint {
  register(provider: TriageTimelineProvider): void;
}

/**
 * Contribute per-system status strips (run history, maintenance windows) to
 * the triage wall screen.
 */
export const triageTimelineExtensionPoint =
  createExtensionPoint<TriageTimelineExtensionPoint>(
    "triage.timeline",
  );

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
  /** Human title of the task source; defaults to a readable form of `sourceId`. */
  title?: string;
  readForPrincipal(args: {
    principal: AuthUser;
    /**
     * The principal's systems in the Home scope AND the selected environment
     * (systems that exist in it), or `null` for "all they can see".
     */
    systemIds: string[] | null;
    /** The top-bar environment the strip is read in, when one is selected. */
    environmentId?: string | null;
  }): Promise<{ accessible: boolean; tasks: TriageTaskDraft[] }>;
}

export interface TriageTasksExtensionPoint {
  register(source: TriageTaskSource): void;
}

/**
 * Contribute a source of per-principal "My tasks" to triage.
 */
export const triageTasksExtensionPoint =
  createExtensionPoint<TriageTasksExtensionPoint>("triage.tasks");

// ─── Wall-link views ─────────────────────────────────────────────────────────

/**
 * The creator of a wall link as of NOW (re-resolved at every read, cached for
 * a minute): a view provider reads on their behalf and may never exceed it.
 */
export interface TriageWallCreator {
  id: string;
  name: string;
  roles: readonly string[];
  accessRules: readonly string[];
  teamIds: readonly string[];
}

/** What a non-Home view answers for one read of a link. */
export type TriageWallViewRead =
  | {
      state: "ok";
      /** Header label (defaults to the link's name). */
      title?: string;
      /** The view's own PUBLIC-SAFE document; its frontend slot renders it. */
      payload: Record<string, unknown>;
    }
  | {
      state: "unavailable";
      /**
       * The creator can no longer be served anything by this link (the target
       * was deleted, or the creator lost access to it): revoke it for good.
       * `false` = fail closed only (a transient problem).
       */
      revoke: boolean;
    };

/**
 * A non-Home view a wall link may show (the dashboards plugin contributes
 * `dashboard`). Triage owns the token, lifecycle, rate limits and the
 * creator re-validation; the provider owns what the view contains and who may
 * be shown it. Registered by the OWNING plugin; triage imports no domain
 * package.
 */
export interface TriageWallViewProvider {
  /** The wall-link `view` this provider serves, e.g. `dashboard`. */
  view: Exclude<WallLinkView, "home">;
  /**
   * May `principal` freeze `scope` into a link of this view? Called at create
   * time, after triage has checked that the principal is an interactive user.
   * Report every problem at once.
   */
  authorizeCreate(args: {
    principal: AuthUser;
    scope: WallLinkScope;
  }): Promise<{ ok: true } | { ok: false; problems: string[] }>;
  /**
   * Read the view for one fetch of a link, AS `creator`: narrowed to what the
   * creator can still read now, bounded in size and public-safe.
   */
  read(args: {
    scope: WallLinkScope;
    creator: TriageWallCreator;
    linkName: string;
    now: Date;
    /** Triage's issues, narrowed to what `creator` may read. */
    readIssues: TriageCreatorIssueReader;
  }): Promise<TriageWallViewRead>;
}

export interface TriageWallViewExtensionPoint {
  register(provider: TriageWallViewProvider): void;
}

/**
 * Contribute a wall-screen view that triage can render and share through a
 * wall link.
 */
export const triageWallViewExtensionPoint =
  createExtensionPoint<TriageWallViewExtensionPoint>(
    "triage.wallView",
  );

// ─── Home coverage gaps ──────────────────────────────────────────────────────

/**
 * One kind of coverage gap Home counts for the systems in the user's scope
 * ("2 without owner"). Registered by the OWNING domain plugin (the catalog
 * knows owners, health checks know assignments, notifications know routes);
 * triage imports none of them.
 */
export interface TriageCoverageGap {
  /** Stable id, e.g. `no-owner`. Unique across contributors. */
  id: string;
  /** Short label that follows the count, sentence case: "without owner". */
  label: string;
  /** Position in the list (lower first, default 100); ties sort by id. */
  order?: number;
  /**
   * Find the systems of `systemIds` that have this gap. `systemIds` is
   * already narrowed to the Home scope AND to what `principal` may see, so
   * the contributor only filters them (one set-based read, never per system)
   * and applies no read check of its own. Return the affected ids: Home shows
   * their count and the systems list filters by the very same ids, so the two
   * cannot disagree. Triage builds the link (the filtered systems list) itself.
   * A gap with no affected system is omitted from Home.
   */
  describe(args: {
    systemIds: string[];
    principal: AuthUser;
  }): Promise<{ systemIds: string[] }>;
}

export interface TriageCoverageGapExtensionPoint {
  registerCoverageGap(gap: TriageCoverageGap): void;
}

/**
 * Contribute a coverage gap to Home ("without owner", "without checks").
 * Registration is buffered, so load order does not matter.
 */
export const homeCoverageGapExtensionPoint =
  createExtensionPoint<TriageCoverageGapExtensionPoint>(
    "triage.homeCoverageGap",
  );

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
