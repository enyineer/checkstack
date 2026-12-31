/**
 * Outcome and target-provider contracts.
 *
 * An OUTCOME is a purpose-specific trigger (and, for state outcomes, a
 * condition) over a TARGET of systems: "System goes down" for the
 * systems in group payments. A domain plugin contributes outcomes through
 * `automationOutcomeExtensionPoint`; the plugin that owns systems, groups,
 * environments and teams (catalog) contributes the target dimensions through
 * `automationTargetProviderExtensionPoint`. automation-backend imports neither.
 *
 * Status: the registries store and validate contributions and back the
 * `searchTargetOptions` / `previewTarget` procedures. Outcome conditions are
 * resolved by `outcome-conditions.ts` and validated by
 * `outcome-condition-validation.ts`. Outcome triggers are compiled by
 * `outcome-compiler.ts`, gated by `dispatch/outcome-gate.ts` and validated by
 * `outcome-trigger-validation.ts`.
 */
import type { RpcClient } from "@checkstack/backend-api";
import type {
  EntityKind,
  PluginIcon,
  Text,
  Versioned,
} from "@checkstack/common";
import type {
  EntityChanged,
  TargetDimension,
  TargetOption,
} from "@checkstack/automation-common";


/** A loose entity state, as `defineEntity` stores it. */
export type OutcomeEntityState = Record<string, unknown>;

/**
 * Where an entity instance sits in the target space: the systems it is about
 * and, for per-environment instances (health `sys::env`), its environment.
 */
export interface OutcomeAnchor {
  systemIds: ReadonlyArray<string>;
  environmentId?: string;
  /**
   * Further entities the instance is about that are not systems (an on-call
   * schedule, a region). A subject is `{ kind, id }` with a qualified entity
   * kind (`oncall.schedule`). Optional and additive: an outcome over systems
   * leaves it out.
   */
  subjects?: ReadonlyArray<{ kind: string; id: string }>;
}

/** The system (and environment) `latestInstanceFor` is asked about. */
export interface LatestInstanceInput {
  systemId: string;
  /** Only an instance of this environment; absent = the system as a whole. */
  environmentId?: string;
}

interface OutcomeSpecBase<TState extends OutcomeEntityState, TParams> {
  /** Local id; qualified on registration to `{pluginId}.{id}`. Persisted. */
  id: string;
  /** Domain the editor groups the outcome under, e.g. `health`. */
  domain: string;
  /** Trigger label, sentence case, e.g. "System goes down". */
  label: Text;
  description?: Text;
  /**
   * Other words people use for this outcome ("declared", "outage"). Matched by
   * search and given to AI agents; never part of the visible description
   * (UX critic M9: synonyms in brackets read as noise to humans).
   */
  keywords?: readonly Text[];
  icon?: PluginIcon;
  /** Link to the outcome's documentation (an absolute https URL or a docs path). */
  docsUrl?: string;
  /** The plugin version that introduced the outcome (semver). */
  since?: string;
  /**
   * Former local ids of this outcome. Outcome ids are persisted in stored
   * automations, so a rename keeps the old id here and the old id still
   * resolves.
   */
  aliases?: readonly string[];
  /**
   * Entity kind (from `defineEntity`) the outcome is evaluated on. Derived
   * from the definition's `entity` by `defineOutcome`.
   */
  entityKind: EntityKind;
  /**
   * What one instance of `entityKind` is called in the editor's wording
   * (singular, lowercase: "incident", "maintenance window"). Default
   * `"system"`: targets select systems and an instance is usually a system's
   * state slice. Declare it when an instance is something else.
   */
  noun?: Text;
  /** Target dimensions this outcome accepts. At least one. */
  targetDimensions: ReadonlyArray<TargetDimension>;
  /** The outcome's parameters, versioned like trigger config. */
  params?: Versioned<TParams>;
  /** Where an instance of `entityKind` sits in the target space. */
  anchor(input: { entityId: string; state: TState }): OutcomeAnchor;
  /**
   * How many systems `anchor` returns for one instance: `one` (default; a
   * health slice, an anomaly) or `many` (a maintenance window or an incident
   * covering several systems). Becomes the outcome trigger's
   * `providesSubject`, which the editor uses to phrase "this run's system"
   * versus "any of this run's systems".
   */
  subjectCardinality?: "one" | "many";
  /**
   * The instance ids of `entityKind` inside a resolved target. Required for
   * `first` / `all` behavior and outcome conditions; also powers the
   * `instanceCount` of `previewTarget`.
   */
  instancesFor?(input: {
    systemIds: ReadonlyArray<string>;
    /** Environment slices to stay within; absent = every environment. */
    environmentIds?: ReadonlyArray<string>;
    /** Environment slices to skip (`exclude.environments`). */
    excludeEnvironmentIds?: ReadonlyArray<string>;
  }): Promise<string[]>;
  /**
   * The instance of `entityKind` that "Check an event" looks at when a person
   * picks one system (and maybe an environment): the one this system saw
   * last, whether or not the outcome holds for it now. `undefined` when the
   * system has none. Never the system's own id, unless that IS the instance id.
   */
  latestInstanceFor(input: LatestInstanceInput): Promise<string | undefined>;
}

/**
 * A state outcome holds over time ("System is down"). The trigger fires
 * on the edge (`!holds(prev) && holds(next)`); the matching condition reads
 * whether it holds now.
 */
export interface StateOutcomeSpec<
  TState extends OutcomeEntityState = OutcomeEntityState,
  TParams = unknown,
> extends OutcomeSpecBase<TState, TParams> {
  shape: "state";
  holds(input: { state: TState; params: TParams }): boolean;
  /** Condition label, e.g. "System is down". Absent = no condition. */
  conditionLabel?: Text;
  /**
   * `true` = the outcome is a condition only: no trigger is compiled for it
   * (`label` still names it in catalogs). Requires `conditionLabel`, since a
   * state outcome must offer a trigger, a condition, or both.
   */
  conditionOnly?: boolean;
  /**
   * Since when the outcome has held for an instance. Required for a
   * condition `for:`; without it such a condition is a validation error.
   */
  heldSince?(input: {
    entityId: string;
    state: TState;
    params: TParams;
  }): Promise<Date | undefined>;
}

/**
 * An event outcome only fires ("Incident opened"). It has no condition and
 * supports the `each` behavior only.
 */
export interface EventOutcomeSpec<
  TState extends OutcomeEntityState = OutcomeEntityState,
  TParams = unknown,
> extends OutcomeSpecBase<TState, TParams> {
  shape: "event";
  matches(input: { changed: EntityChanged; params: TParams }): boolean;
}

export type OutcomeSpec<
  TState extends OutcomeEntityState = OutcomeEntityState,
  TParams = unknown,
> = StateOutcomeSpec<TState, TParams> | EventOutcomeSpec<TState, TParams>;

/** A stored outcome: the spec plus its qualified id and owning plugin. */
export type RegisteredOutcome = OutcomeSpec & {
  qualifiedId: string;
  ownerPluginId: string;
};

// ─── Target providers ────────────────────────────────────────────────────

/**
 * The principal whose visibility applies to a read: the signed-in user at
 * save / preview time, the automation's `runAs` service account at run time.
 * The client re-enters the router AS that principal, so the provider's own
 * access rules and team scope decide what it may see.
 */
export interface TargetReader {
  rpcClient: RpcClient;
}

/** Systems a dimension's ids select, and the ids the provider did not know. */
export interface TargetSystemsResolution {
  systemIds: ReadonlyArray<string>;
  unknownIds: ReadonlyArray<string>;
}

/**
 * One target dimension (`systems`, `groups`, `environments`, `teams`). A
 * dimension has at most one provider per instance.
 */
export interface AutomationTargetProvider {
  id: TargetDimension;
  /** Sentence-case label, e.g. "Groups". */
  label: Text;
  /** Lucide icon the editor shows next to the dimension. */
  icon?: PluginIcon;
  /** Options the reader can see whose name matches `query`. */
  search(input: {
    query: string;
    limit: number;
    reader: TargetReader;
  }): Promise<TargetOption[]>;
  /** Names of the given ids the reader can see; others are left out. */
  describe(input: {
    ids: ReadonlyArray<string>;
    reader: TargetReader;
  }): Promise<TargetOption[]>;
  /**
   * The systems the ids select, ignoring visibility (it is applied to the
   * resulting systems afterwards). For `systems` this is the known subset of
   * the ids; for `environments` the systems linked to them.
   */
  resolveSystems(input: {
    ids: ReadonlyArray<string>;
  }): Promise<TargetSystemsResolution>;
  /** Fast path: whether the ids select `systemId`. */
  containsSystem(input: {
    ids: ReadonlyArray<string>;
    systemId: string;
  }): Promise<boolean>;
  /**
   * Save-time check with the USER's reader: the ids the reader may NOT read
   * (one validation issue each). Empty when every id is readable.
   */
  assertReadable(input: {
    ids: ReadonlyArray<string>;
    reader: TargetReader;
  }): Promise<{ unreadableIds: string[] }>;
  /** Run-time filter with the run-as reader: the readable subset of ids. */
  filterReadable(input: {
    ids: ReadonlyArray<string>;
    reader: TargetReader;
  }): Promise<string[]>;
}
