import { pluginMetadata } from "@checkstack/triage-common";
import {
  createExtensionPoint,
  createSingleOwnerExtensionPoint,
  type AuthUser,
} from "@checkstack/backend-api";
import type { AccessRule, StatusKind, Text } from "@checkstack/common";
import type {
  TriageCreatorIssueReader,
  TriageIssueDraft,
  TriageIssueKindDefinition,
  WallLinkScope,
  WallLinkView,
} from "@checkstack/triage-common";

// ─── Issue sources ───────────────────────────────────────────────────────────

/** Listener a source calls when its issues may have changed. */
export type TriageChangeListener = (args: { systemIds?: string[] }) => void;

/** Stops a subscription; idempotent. */
export type TriageUnsubscribe = () => void;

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
  /**
   * Stable id QUALIFIED by the contributing plugin (`healthcheck.issues`,
   * `slo.issues`): the registry verifies the prefix, so no other plugin can
   * squat it. Part of every issue id and of the stored acknowledgement
   * fingerprints.
   */
  sourceId: string;
  /**
   * Human title of the source ("Health checks", "Dependency problems"), shown
   * when the caller cannot read it ("Not checked: Dependency problems").
   */
  title: Text;
  /**
   * The kinds this source reports (from `defineTriageIssueKind`): their words
   * and how they interact with other kinds on a system (`demotes`, `absorbs`).
   * Every kind id must be qualified by the contributing plugin. A draft without
   * its own `kind` gets the FIRST declared kind; a source with several kinds
   * sets `kind` on the drafts of the others.
   */
  kinds: readonly [TriageIssueKindDefinition, ...TriageIssueKindDefinition[]];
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
   * Read the source's current issues for ONLY these systems, from shared
   * durable storage. Optional: when present, triage uses it where it needs just
   * a few systems' own issues (the descriptor stored with an acknowledgement or
   * snooze) instead of the global read. The result must equal `readAll()`
   * filtered to `systemIds`.
   */
  readForSystems?(args: {
    systemIds: readonly string[];
  }): Promise<TriageIssueDraft[]>;
  /**
   * Register triage's change listener. Call the listener whenever the issues
   * may have changed (use {@link createTriageChangeNotifier}); triage evicts
   * the cached result and broadcasts `TRIAGE_ISSUES_CHANGED`. Without it the
   * cache TTL (15 s) bounds staleness. Returns the UNSUBSCRIBE: triage calls
   * it when the source is removed (its plugin is uninstalled).
   */
  subscribe?(listener: TriageChangeListener): TriageUnsubscribe;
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
createExtensionPoint<TriageIssuesExtensionPoint>({
    plugin: pluginMetadata,
    id: "issues",
    contributions: { register: { ids: "qualified", idAt: "sourceId" } },
    description: "Contribute a source of current issues to triage, read for all systems and gated per source.",
    since: "1.0.0",
  });

// ─── Scopes ──────────────────────────────────────────────────────────────────

/**
 * The systems a scope stands for, for one principal:
 * - `systems`: exactly these systems (may be empty: the scope applies but has none),
 * - `all`: every system the principal can read (same as the built-in `all`),
 * - `unavailable`: the scope does not apply to this principal (a user with no
 *   teams has no teams scope) and is left out of the switch.
 */
export type TriageScopeResolution =
  | { kind: "systems"; systemIds: string[] }
  | { kind: "all" }
  | { kind: "unavailable" };

/**
 * Resolves the systems in one Home scope for a principal. `catalog.teams` is
 * contributed by the catalog (owner/editor grants of the caller's teams),
 * `navigation.starred` by the navigation plugin. `all` is built in. Scope ids
 * are qualified by the contributing plugin (verified at registration) and are
 * persisted in each user's Home preferences.
 */
export interface TriageScopeProvider {
  /** Qualified id, `<pluginId>.<scope>`. */
  scope: string;
  /** Switch label ("My teams"). */
  label: Text;
  /** Sentence under the Home title, e.g. "Showing your starred systems". */
  summary: Text;
  /** Why the scope can be empty ("You have not starred any systems yet."). */
  emptyText?: Text;
  /** Lower first in the switch (default 100); ties sort by id. */
  order?: number;
  /**
   * Offer this scope as the DEFAULT for a caller who has not chosen one: the
   * first default candidate (by `order`) that resolves to at least one system
   * is used, otherwise `all`. The catalog's teams scope is one.
   */
  defaultCandidate?: boolean;
  /**
   * Retired ids of this scope (the unqualified id it had before 1.0, kept so a
   * bookmarked `?scope=teams` or a browser's saved choice still resolves).
   */
  aliases?: readonly string[];
  /** A summary that depends on the caller ("Showing systems owned by Payments"). */
  describe?(args: { principal: AuthUser }): Promise<{ summary: string }>;
  resolveSystemIds(args: {
    principal: AuthUser;
  }): Promise<TriageScopeResolution>;
}

export interface TriageScopeExtensionPoint {
  register(provider: TriageScopeProvider): void;
}

/**
 * Contribute a Home scope (the switch above the issue table).
 */
export const triageScopeExtensionPoint =
createExtensionPoint<TriageScopeExtensionPoint>({
    plugin: pluginMetadata,
    id: "scope",
    contributions: { register: { ids: "qualified", idAt: "scope" } },
    description: "Contribute a Home scope (the switch above the issue table).",
    since: "1.0.0",
  });

// ─── System directory ────────────────────────────────────────────────────────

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
}

export interface TriageSystemDirectoryExtensionPoint {
  register(directory: TriageSystemDirectory): void;
}

/**
 * Supply the system directory (names, owners, readable systems). SINGLE
 * OWNER: one plugin per instance, a second contributor fails its boot naming
 * both plugins. A deleted system is announced by the catalog's
 * `coreHooks.resourceDeleted`, not by the directory.
 */
export const triageSystemDirectoryExtensionPoint =
  createSingleOwnerExtensionPoint<TriageSystemDirectoryExtensionPoint>({
    plugin: pluginMetadata,
    id: "systemDirectory",
    contributions: { register: "call" },
    description: "Supply the system directory (names, owners, readable systems).",
    since: "1.0.0",
  });

// ─── Responders ──────────────────────────────────────────────────────────────

/** The person handling a system's open problems, as a provider reports it. */
export interface TriageResponder {
  userId: string;
  name: string;
  /**
   * How many OTHER people this provider knows handle the system's other open
   * problems (on top of the responders it lists).
   */
  others?: number;
}

/**
 * Names the person who is handling each system's current problems, shown next
 * to the owner team on Home. Contributed by the plugin that stores responders
 * (problems); triage knows nothing about where they come from. Only systems
 * with a responder appear in the answer.
 */
export interface TriageResponderProvider {
  /**
   * Lower first (default 100). When several providers name responders for the
   * same system, triage concatenates them in provider-priority order (then in
   * the order each provider returned them), drops a user already named, and
   * shows the FIRST as the responder; every further distinct user counts as one
   * of "others".
   */
  priority?: number;
  /** The responders of each system, most relevant first. */
  respondersOf(args: {
    systemIds: string[];
  }): Promise<Map<string, TriageResponder[]>>;
}

export interface TriageResponderExtensionPoint {
  register(provider: TriageResponderProvider): void;
}

/**
 * Supply the person handling each system's open problems, shown next to the
 * owner team on Home.
 */
export const triageResponderExtensionPoint =
  createExtensionPoint<TriageResponderExtensionPoint>({
    plugin: pluginMetadata,
    id: "responders",
    contributions: { register: "call" },
    description: "Supply the person handling each system's open problems, shown next to the owner team on Home.",
    since: "1.0.0",
  });

// ─── Wall timelines ──────────────────────────────────────────────────────────

/** The time window of a wall's heartbeat strips. */
export interface TriageTimelineWindow {
  from: Date;
  to: Date;
  buckets: number;
}

/** One bucket of a strip: its status and what it stands for. */
export interface TriageTimelineBucket {
  /** `null` = nothing known for this window. */
  status: StatusKind | null;
  /** Short plain text for a tooltip ("Maintenance: DB upgrade"); never an id. */
  label?: string;
  /**
   * This bucket EXPLAINS dips other providers report in the same window (a
   * maintenance window's hatch): when any provider flags a bucket, its status
   * wins the merge instead of the worst status.
   */
  explains?: boolean;
}

/** One system's strip from one provider. */
export interface TriageTimeline {
  /** Exactly `window.buckets` entries, oldest first. */
  buckets: TriageTimelineBucket[];
  /** Start of the next maintenance within a day (ISO), if the provider knows one. */
  nextMaintenanceAt?: string | null;
  /** End of the maintenance window in progress now (ISO), if the provider knows one. */
  maintenanceEndsAt?: string | null;
}

/**
 * A contributor of per-system status strips for the wall screen (health
 * checks contribute run history, maintenance contributes its windows).
 * Registered by the OWNING domain plugin; triage merges the strips (the
 * highest-precedence status wins, see `mergeStatuses`) and gates each provider
 * per principal on `accessRule` exactly like an issue source.
 */
export interface TriageTimelineProvider {
  /** Qualified id (`healthcheck.timeline`), verified against the contributing plugin. */
  sourceId: string;
  /** Human title of the strip source ("Health checks"), shown when a caller cannot read it. */
  title: Text;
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
createExtensionPoint<TriageTimelineExtensionPoint>({
    plugin: pluginMetadata,
    id: "timeline",
    contributions: { register: { ids: "qualified", idAt: "sourceId" } },
    description: "Contribute per-system status strips (run history, maintenance windows) to the triage wall screen.",
    since: "1.0.0",
  });

// ─── My tasks ────────────────────────────────────────────────────────────────

/** How one kind of task reads on the "My tasks" strip. Declared by the source. */
export interface TriageTaskKindDefinition {
  /** Qualified id, `<pluginId>.<kind>`. */
  id: string;
  /** What the kind is called on the card ("Incident needs an update"). */
  label: Text;
  /** Call to action when the task links somewhere ("Post an update"). */
  actionLabel?: Text;
  /** Strip order, lower first (default 100; ties keep the source's order). */
  rank?: number;
  /**
   * Noun of the countdown a task with `dueAt` shows ("Maintenance" reads
   * "Maintenance in 2h"). Omit for a task that shows only its label.
   */
  dueNoun?: Text;
}

/** A task as a source reports it; triage qualifies the id with the source id. */
export interface TriageTaskDraft {
  localId: string;
  /** One of the source's declared {@link TriageTaskKindDefinition} ids. */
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
  /** Qualified id (`maintenance.tasks`), verified against the contributing plugin. */
  sourceId: string;
  /** Human title of the task source. */
  title: Text;
  /** The task kinds this source reports; a draft naming any other kind is dropped. */
  kinds: readonly [TriageTaskKindDefinition, ...TriageTaskKindDefinition[]];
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
createExtensionPoint<TriageTasksExtensionPoint>({
    plugin: pluginMetadata,
    id: "tasks",
    contributions: { register: { ids: "qualified", idAt: "sourceId" } },
    description: "Contribute a source of per-principal \"My tasks\" to triage.",
    since: "1.0.0",
  });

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
  /**
   * The wall-link `view` this provider serves: a qualified id
   * (`dashboards.dashboard`), verified against the contributing plugin. Stored
   * on every wall link of the view.
   */
  view: WallLinkView;
  /**
   * May `principal` freeze `scope` into a link of this view? Called at create
   * time, after triage has checked that the principal is an interactive user.
   * The provider owns the shape of its own scope and of the environment (a
   * view that takes none rejects it). Report every problem at once.
   */
  authorizeCreate(args: {
    principal: AuthUser;
    scope: WallLinkScope;
    environmentId: string | null;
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
createExtensionPoint<TriageWallViewExtensionPoint>({
    plugin: pluginMetadata,
    id: "wallView",
    contributions: { register: { ids: "qualified", idAt: "view" } },
    description: "Contribute a wall-screen view that triage can render and share through a wall link.",
    since: "1.0.0",
  });

// ─── Coverage gaps ───────────────────────────────────────────────────────────

/**
 * One kind of coverage gap Home counts for the systems in the user's scope
 * ("2 without owner"). Registered by the OWNING domain plugin (the catalog
 * knows owners, health checks know assignments, notifications know routes);
 * triage imports none of them.
 */
export interface TriageCoverageGap {
  /** Qualified id, e.g. `catalog.no-owner`; verified against the contributing plugin. */
  id: string;
  /** Short label that follows the count, sentence case: "without owner". */
  label: Text;
  /**
   * Position in the list: lower first, default 100, ties sort by id. Orders are
   * relative within the instance, not a reserved range: leave the default
   * unless your gap must precede or follow a specific other one.
   */
  order?: number;
  /**
   * True when a system with this gap has NOTHING measuring its status (a system
   * "without checks"). Home never counts such a system as Up: it reports it as
   * "no data" (the one status model: `nodata` is never a false `up`).
   */
  unmeasured?: boolean;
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
  register(gap: TriageCoverageGap): void;
}

/**
 * Contribute a coverage gap to Home ("without owner", "without checks").
 * Registration is buffered, so load order does not matter.
 */
export const triageCoverageGapExtensionPoint =
  createExtensionPoint<TriageCoverageGapExtensionPoint>({
    plugin: pluginMetadata,
    id: "coverageGap",
    contributions: { register: { ids: "qualified" } },
    description: "Contribute a coverage gap to Home (\"without owner\", \"without checks\").",
    since: "1.0.0",
  });

// ─── Acknowledge ─────────────────────────────────────────────────────────────

/**
 * Acknowledge a system's problems on Home on behalf of a user (the on-call
 * engineer who acknowledged a page). Triage runs the SAME authorization as the
 * Acknowledge button: the call executes as `userId`, so a user who may not read
 * the system is refused (the call throws), and the acknowledgement hook fires.
 */
export interface TriageAcknowledgeExtensionPoint {
  acknowledgeAs(args: {
    userId: string;
    systemId: string;
    note?: string;
  }): Promise<void>;
}

/**
 * The handle a domain plugin uses to acknowledge on Home for a user, so it
 * needs no host-level impersonation service. Available once triage has
 * initialized (use it from a handler or `afterPluginsReady`).
 *
 * @calledAfterInit
 */
export const triageAcknowledgeExtensionPoint =
  createExtensionPoint<TriageAcknowledgeExtensionPoint>({
    plugin: pluginMetadata,
    id: "acknowledge",
    contributions: { acknowledgeAs: "call" },
    description: "The handle a domain plugin uses to acknowledge on Home for a user, so it needs no host-level impersonation service.",
    since: "1.0.0",
  });

// ─── Change notifier helper ──────────────────────────────────────────────────

/**
 * A tiny in-process change notifier for a source: the domain calls `notify`
 * at its change points and passes `subscribe` on its {@link TriageIssueSource}.
 * When triage is not installed nobody subscribes, so nothing is buffered.
 */
export interface TriageChangeNotifier {
  notify(args?: { systemIds?: string[] }): void;
  subscribe(listener: TriageChangeListener): TriageUnsubscribe;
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
      return () => {
        const at = listeners.indexOf(listener);
        if (at !== -1) listeners.splice(at, 1);
      };
    },
  };
}
