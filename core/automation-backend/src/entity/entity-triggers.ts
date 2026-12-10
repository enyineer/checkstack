/**
 * Entity-driven automation triggers, derived from `defineEntity`.
 *
 * A reactive entity already knows when it changes. The domain that owns it
 * describes WHICH changes are automation triggers once, as data on the entity:
 *
 * ```ts
 * defineEntity({
 *   kind: INCIDENT_ENTITY_KIND,
 *   state, read,
 *   toPayload: incidentChangeToPayload,
 *   triggers: [incidentCreatedTrigger, incidentResolvedTrigger],
 * });
 * ```
 *
 * The extension point then registers each trigger in the trigger registry
 * (qualified with the owning plugin id: `incident` + `created` ->
 * `incident.created`), and Stage-1 routing derives the fired trigger ids from
 * the entity's changes by evaluating each trigger's `when`. There is no second
 * place to keep a trigger definition, a deriver and an event-id constant in
 * step, and no hand-written `setup`/`hook` for a trigger that is fired by the
 * entity change itself.
 */
import type { z } from "zod";
import type { EntityChanged } from "@checkstack/automation-common";

import type { TriggerDefinition } from "../action-types";
import { makeEntityDrivenTriggerSetup } from "../entity-driven-trigger";

/** What the owning domain declares for one entity-driven trigger. */
export interface EntityTriggerSpec<TPayload = unknown> {
  /** Local trigger id; qualified on registration to `{pluginId}.{id}`. */
  id: string;
  /** Name for the editor's trigger catalog. */
  label: string;
  description: string;
  /** UI grouping. Defaults to "Uncategorized". */
  category?: string;
  /** Lucide icon name for the editor. */
  icon?: TriggerDefinition["icon"];
  /** Schema of the domain-named `trigger.payload` this trigger exposes. */
  payloadSchema: z.ZodType<TPayload>;
  /** Durable lookup key of the entity a run is "about" (see `TriggerDefinition`). */
  contextKey?: (payload: TPayload) => string | undefined;
  /** Human label for the dimension `contextKey` extracts. */
  contextKeyLabel?: string;
  /**
   * Does this entity change fire the trigger? Pure + synchronous. A change
   * never reaches here when it is a no-op diff, so an update always carries a
   * real change; `prev === null` is a create and `next === null` a tombstone.
   */
  when: (changed: EntityChanged) => boolean;
}

/**
 * An entity-driven trigger with its payload type erased: what a heterogeneous
 * `triggers` list holds (one entity declares triggers with different payloads).
 * Any `EntityTriggerSpec<T>` is assignable to it.
 */
export type AnyEntityTriggerSpec = Omit<
  EntityTriggerSpec,
  "contextKey" | "payloadSchema"
> & {
  payloadSchema: z.ZodType;
  contextKey?: (payload: never) => string | undefined;
};

/**
 * Declare an entity-driven trigger with a typed payload. The returned spec is
 * what `defineEntity({ triggers })` takes; the payload type is erased there
 * because one entity declares triggers with different payloads.
 */
export function defineEntityTrigger<TPayload>(
  spec: EntityTriggerSpec<TPayload>,
): EntityTriggerSpec<TPayload> {
  return spec;
}

/** The qualified trigger ids (`{pluginId}.{id}`) a change fires, in declaration order. */
export function deriveEntityTriggerEvents({
  pluginId,
  triggers,
  changed,
}: {
  pluginId: string;
  triggers: ReadonlyArray<AnyEntityTriggerSpec>;
  changed: EntityChanged;
}): string[] {
  return triggers
    .filter((trigger) => trigger.when(changed))
    .map((trigger) => `${pluginId}.${trigger.id}`);
}

/**
 * The registry definition of an entity-driven trigger: fired by the entity
 * change (no `hook`), with the no-op `setup` the registry requires so it
 * registers cleanly into the editor's trigger catalog.
 */
export function toTriggerDefinition(
  spec: AnyEntityTriggerSpec,
): TriggerDefinition<unknown> {
  const { when: _when, ...definition } = spec;
  return {
    ...definition,
    contextKey: definition.contextKey as TriggerDefinition<unknown>["contextKey"],
    setup: makeEntityDrivenTriggerSetup<unknown, void>(),
  };
}
