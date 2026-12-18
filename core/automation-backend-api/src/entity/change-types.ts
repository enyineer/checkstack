import type { EntityChanged } from "@checkstack/automation-common";
import type { EntityChangeOf } from "./entity-type";
import type { EntityTriggerPayloadResult } from "./entity-triggers";

/**
 * Derive the qualified trigger event id(s) a change of one entity kind
 * should route to. Pure + synchronous. Returns `[]` for "no trigger event".
 */
export type EntityChangeDeriver = (
  changed: EntityChanged,
) => ReadonlyArray<string>;

/**
 * Map an entity change (typed as the entity's state) to the kind's DOMAIN
 * payload: the domain-named keys (`incidentId`, `systemId`, ...) an OUTCOME
 * trigger's `trigger.payload` carries next to its outcome fields (the outcome
 * payload schema is open). Pure + synchronous. Plain entity triggers declare
 * their own typed `toPayload` (see `defineEntityTrigger`).
 */
export type EntityChangePayloadMapper<
  TState extends Record<string, unknown> = Record<string, unknown>,
> = (changed: EntityChangeOf<TState>) => Record<string, unknown>;

/**
 * Build a payload from a raw change, validating as it goes (see
 * `entityTriggerPayload`). What the registry stores per trigger and per kind.
 */
export type EntityChangePayloadBuilder = (
  changed: EntityChanged,
) => EntityTriggerPayloadResult;
