import type { EntityChanged } from "@checkstack/automation-common";
import type { EntityChangeOf } from "./entity-type";
import type { EntityTriggerPayloadResult } from "./entity-triggers";
import type { MaybePromise } from "../action-types";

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
 * payload schema is open). May be async for a field that is looked up (a system's
 * name), so keep it to one cheap read. Plain entity triggers declare
 * their own typed `toPayload` (see `defineEntityTrigger`).
 */
export type EntityChangePayloadMapper<
  TState extends Record<string, unknown> = Record<string, unknown>,
> = (changed: EntityChangeOf<TState>) => MaybePromise<Record<string, unknown>>;

/**
 * Build a payload from a raw change, validating as it goes (see
 * `entityTriggerPayload`). What the registry stores per trigger and per kind.
 */
export type EntityChangePayloadBuilder = (
  changed: EntityChanged,
) => MaybePromise<EntityTriggerPayloadResult>;
