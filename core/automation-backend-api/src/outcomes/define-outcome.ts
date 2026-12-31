/**
 * `defineOutcome`: THE way a plugin declares an outcome.
 *
 * The definition names the entity it is evaluated on (`entity`, from
 * `defineEntityType` or the handle `defineEntity` returns) instead of a bare
 * kind string, so the state type every callback sees is INFERRED from the
 * entity's state schema, and the params type from `params`. A callback that
 * reads a field the entity state does not have does not compile.
 *
 * The result is the erased `OutcomeSpec` the outcome registry stores. Its
 * callbacks validate before delegating: the state passed in (read from the
 * owning plugin or carried by an entity change across the event bus) is parsed
 * with the entity's state schema, and the params with the outcome's params
 * schema, so the typed callbacks never see an unchecked value.
 */
import type { PluginIcon, Text, Versioned } from "@checkstack/common";
import type {
  EntityChanged,
  TargetDimension,
} from "@checkstack/automation-common";

import {
  parseEntityChange,
  type EntityChangeOf,
  type EntityType,
} from "../entity/entity-type";
import type { EventOutcomeSpec, OutcomeAnchor, OutcomeEntityState, StateOutcomeSpec } from "./outcome-types";

interface OutcomeDefinitionBase<TState extends OutcomeEntityState, TParams> {
  /**
   * The entity the outcome is evaluated on. Its state schema types every
   * callback's `state`; its kind becomes the outcome's `entityKind`.
   */
  entity: EntityType<TState>;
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
  keywords?: readonly string[];
  icon?: PluginIcon;
  /** What one instance is called in the editor's wording (see `OutcomeSpec.noun`). */
  noun?: Text;
  /** Target dimensions this outcome accepts. At least one. */
  targetDimensions: ReadonlyArray<TargetDimension>;
  /** The outcome's parameters, versioned like trigger config. */
  params?: Versioned<TParams>;
  /** Where an instance sits in the target space. */
  anchor: (input: {
    entityId: string;
    state: NoInfer<TState>;
  }) => OutcomeAnchor;
  /** `one` (default) or `many` systems per instance (see `OutcomeSpec`). */
  subjectCardinality?: "one" | "many";
  /** The instance ids inside a resolved target (see `OutcomeSpec`). */
  instancesFor?: StateOutcomeSpec["instancesFor"];
  /** The instance one picked system saw last (see `OutcomeSpec`). */
  latestInstanceFor: StateOutcomeSpec["latestInstanceFor"];
}

/** A state outcome definition: holds over time, trigger on the edge. */
export interface StateOutcomeDefinition<
  TState extends OutcomeEntityState,
  TParams,
> extends OutcomeDefinitionBase<TState, TParams> {
  shape: "state";
  holds: (input: {
    state: NoInfer<TState>;
    params: NoInfer<TParams>;
  }) => boolean;
  conditionLabel?: Text;
  conditionOnly?: boolean;
  heldSince?: (input: {
    entityId: string;
    state: NoInfer<TState>;
    params: NoInfer<TParams>;
  }) => Promise<Date | undefined>;
}

/** An event outcome definition: only fires, on a matching change. */
export interface EventOutcomeDefinition<
  TState extends OutcomeEntityState,
  TParams,
> extends OutcomeDefinitionBase<TState, TParams> {
  shape: "event";
  matches: (input: {
    changed: EntityChangeOf<NoInfer<TState>>;
    params: NoInfer<TParams>;
  }) => boolean;
}

export type OutcomeDefinition<TState extends OutcomeEntityState, TParams> =
  | StateOutcomeDefinition<TState, TParams>
  | EventOutcomeDefinition<TState, TParams>;

/** Marks an outcome that went through {@link defineOutcome}. */
export const DEFINED_OUTCOME = "use defineOutcome()";

/**
 * The erased, validated outcome `automationOutcomeExtensionPoint` accepts.
 * Only {@link defineOutcome} produces it.
 */
export type DefinedOutcome = DefinedStateOutcome | DefinedEventOutcome;

/** A defined state outcome (`holds`, optional condition). */
export type DefinedStateOutcome = StateOutcomeSpec & {
  readonly [DEFINED_OUTCOME]: true;
};

/** A defined event outcome (`matches`, trigger only). */
export type DefinedEventOutcome = EventOutcomeSpec & {
  readonly [DEFINED_OUTCOME]: true;
};

/** Define a state outcome with params: callbacks are typed from its schema. */
export function defineOutcome<TState extends OutcomeEntityState, TParams>(
  definition: StateOutcomeDefinition<TState, TParams> & {
    params: Versioned<TParams>;
  },
): DefinedStateOutcome;
/** Define an event outcome with params: callbacks are typed from its schema. */
export function defineOutcome<TState extends OutcomeEntityState, TParams>(
  definition: EventOutcomeDefinition<TState, TParams> & {
    params: Versioned<TParams>;
  },
): DefinedEventOutcome;
/** Define a state outcome without params: callbacks receive `params: undefined`. */
export function defineOutcome<TState extends OutcomeEntityState>(
  definition: StateOutcomeDefinition<TState, undefined> & {
    params?: undefined;
  },
): DefinedStateOutcome;
/** Define an event outcome without params: callbacks receive `params: undefined`. */
export function defineOutcome<TState extends OutcomeEntityState>(
  definition: EventOutcomeDefinition<TState, undefined> & {
    params?: undefined;
  },
): DefinedEventOutcome;
export function defineOutcome<TState extends OutcomeEntityState, TParams>(
  definition: OutcomeDefinition<TState, TParams | undefined>,
): DefinedOutcome {
  const { entity, params: versionedParams } = definition;
  const describe = `Outcome "${definition.id}"`;

  const readState = (raw: OutcomeEntityState): TState => {
    const parsed = entity.state.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `${describe}: the entity state does not match the "${entity.kind}" state schema (${parsed.error.message})`,
      );
    }
    return parsed.data;
  };

  // The registry callers pass params already parsed from the stored config;
  // they are re-validated with the same schema (no transforms in outcome
  // params) and the last result is reused, since an aggregate calls `holds`
  // once per instance with the same params.
  let lastRaw: unknown;
  let lastParsed: TParams | undefined;
  let hasLast = false;
  const readParams = (raw: unknown): TParams | undefined => {
    if (!versionedParams) return undefined;
    if (hasLast && raw === lastRaw) return lastParsed;
    const parsed = versionedParams.validate(raw);
    lastRaw = raw;
    lastParsed = parsed;
    hasLast = true;
    return parsed;
  };

  const base = {
    id: definition.id,
    domain: definition.domain,
    label: definition.label,
    description: definition.description,
    keywords: definition.keywords,
    icon: definition.icon,
    entityKind: entity.kind,
    noun: definition.noun,
    targetDimensions: definition.targetDimensions,
    params: versionedParams,
    subjectCardinality: definition.subjectCardinality,
    instancesFor: definition.instancesFor,
    latestInstanceFor: definition.latestInstanceFor,
    anchor: ({
      entityId,
      state,
    }: {
      entityId: string;
      state: OutcomeEntityState;
    }) => definition.anchor({ entityId, state: readState(state) }),
  };

  if (definition.shape === "event") {
    const { matches } = definition;
    const spec: EventOutcomeSpec = {
      ...base,
      shape: "event",
      matches: ({
        changed,
        params,
      }: {
        changed: EntityChanged;
        params: unknown;
      }) => {
        const parsed = parseEntityChange({ entity, changed });
        if (!parsed.ok) throw new Error(`${describe}: ${parsed.reason}`);
        return matches({ changed: parsed.change, params: readParams(params) });
      },
    };
    return { ...spec, [DEFINED_OUTCOME]: true };
  }

  const { holds, heldSince } = definition;
  const spec: StateOutcomeSpec = {
    ...base,
    shape: "state",
    conditionLabel: definition.conditionLabel,
    conditionOnly: definition.conditionOnly,
    holds: ({ state, params }) =>
      holds({ state: readState(state), params: readParams(params) }),
    heldSince: heldSince
      ? ({ entityId, state, params }) =>
          heldSince({
            entityId,
            state: readState(state),
            params: readParams(params),
          })
      : undefined,
  };
  return { ...spec, [DEFINED_OUTCOME]: true };
}
