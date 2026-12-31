/**
 * Entity-driven automation triggers, derived from `defineEntity`.
 *
 * A reactive entity already knows when it changes. The domain that owns it
 * describes WHICH changes are automation triggers once, as data on the entity:
 *
 * ```ts
 * const stationEntity = defineEntityType({
 *   kind: entityKind("station"),
 *   state: z.object({ online: z.boolean() }),
 * });
 * env.getExtensionPoint(entityExtensionPoint).defineEntity({
 *   ...stationEntity,
 *   // from the plugin's own table
 *   read: async (ids) => Object.fromEntries(ids.map((id) => [id, { online: true }])),
 *   triggers: [
 *     defineEntityTrigger({
 *       entity: stationEntity,
 *       id: "offline",
 *       label: "Station went offline",
 *       description: "Fires when a station stops reporting.",
 *       category: "Stations",
 *       payloadSchema: z.object({ stationId: z.string() }),
 *       toPayload: (changed) => ({ stationId: changed.id }),
 *       when: (changed) => changed.prev?.online === true && changed.next?.online === false,
 *     }),
 *   ],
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
import { extractErrorMessage, type Text } from "@checkstack/common";
import type { EntityChanged } from "@checkstack/automation-common";

import {
  defineTrigger,
  type DefinedTrigger,
  type MaybePromise,
  type TriggerDefinition,
} from "../action-types";
import { makeEntityDrivenTriggerSetup } from "../entity-driven-trigger";
import {
  parseEntityChange,
  type EntityChangeOf,
  type EntityType,
} from "./entity-type";

/** What the owning domain declares for one entity-driven trigger. */
export interface EntityTriggerSpec<
  TState extends Record<string, unknown>,
  TPayload,
> {
  /**
   * The entity whose changes fire the trigger (`defineEntityType`). `when` and
   * `toPayload` receive its changes with `prev` / `next` typed and validated
   * as its state.
   */
  entity: EntityType<TState>;
  /** Local trigger id; qualified on registration to `{pluginId}.{id}`. Persisted. */
  id: string;
  /** Name for the editor's trigger catalog. */
  label: Text;
  description: Text;
  /** UI grouping heading in the pickers: the domain it belongs to ("Health", "Incidents"). Required. */
  category: string;
  /** Lucide icon name for the editor. */
  icon?: TriggerDefinition["icon"];
  /** Schema of the domain-named `trigger.payload` this trigger exposes. */
  payloadSchema: z.ZodType<TPayload>;
  /**
   * Map a change to this trigger's `trigger.payload`. The return type is the
   * payload schema's type, so a mapper that drifts from the schema does not
   * compile; the result is still validated against the schema at run time
   * (a change that maps to an invalid payload is logged and skipped). May be
   * async for a field that is looked up, like the name of the system; it runs
   * once per firing, so keep it to one cheap read.
   */
  toPayload(changed: EntityChangeOf<TState>): MaybePromise<NoInfer<TPayload>>;
  /** The id of the changed entity, read from the payload (see `TriggerDefinition`). */
  contextKey?(args: { payload: TPayload }): MaybePromise<string | undefined>;
  /** Human label for the dimension `contextKey` extracts. */
  contextKeyLabel?: Text;
  /**
   * Does this entity change fire the trigger? Pure + synchronous. A change
   * never reaches here when it is a no-op diff, so an update always carries a
   * real change; `prev === null` is a create and `next === null` a tombstone.
   */
  when(changed: EntityChangeOf<TState>): boolean;
  /**
   * Whether what the trigger is about is (still) true of an entity in `state`:
   * for "a system went down" that it is down, however bad. Decides a trigger's
   * `for:` duration - the wait ends early when it turns false, and starts over
   * when the trigger fires again. `payload` is the payload it fired with. Pure +
   * synchronous. Omit it for a trigger whose event cannot end.
   */
  stillHolds?(args: { state: TState; payload: NoInfer<TPayload> }): boolean;
}

/** Marks an entity trigger that went through {@link defineEntityTrigger}. */
export const DEFINED_ENTITY_TRIGGER = "use defineEntityTrigger()";

/** An entity trigger checked by {@link defineEntityTrigger}, generics kept. */
export type DefinedEntityTrigger<
  TState extends Record<string, unknown>,
  TPayload = unknown,
> = EntityTriggerSpec<TState, TPayload> & {
  readonly [DEFINED_ENTITY_TRIGGER]: true;
};

/**
 * An entity trigger with its payload type erased: what a heterogeneous
 * `triggers` list holds (one entity declares triggers with different
 * payloads). Any `DefinedEntityTrigger<TState, P>` is assignable to it.
 */
export type AnyEntityTriggerSpec<
  TState extends Record<string, unknown> = Record<string, unknown>,
> = DefinedEntityTrigger<TState, unknown>;

/**
 * Declare an entity-driven trigger. THE way to declare one: the payload type is
 * inferred from `payloadSchema`, the change type from `entity`, and `toPayload`
 * / `when` / `contextKey` are checked against both. The result is what
 * `defineEntity({ triggers })` takes.
 */
export function defineEntityTrigger<
  TState extends Record<string, unknown>,
  TPayload,
>(
  spec: EntityTriggerSpec<TState, TPayload>,
): DefinedEntityTrigger<TState, TPayload> {
  return { ...spec, [DEFINED_ENTITY_TRIGGER]: true };
}

/**
 * The qualified trigger ids (`{pluginId}.{id}`) a change fires, in declaration
 * order. A change that does not match the entity's state schema fires nothing
 * (its payload could not be built either; `entityTriggerPayload` reports why).
 */
export function deriveEntityTriggerEvents<
  TState extends Record<string, unknown>,
>({
  pluginId,
  triggers,
  changed,
}: {
  pluginId: string;
  triggers: ReadonlyArray<AnyEntityTriggerSpec<TState>>;
  changed: EntityChanged;
}): string[] {
  return triggers
    .filter((trigger) => {
      const parsed = parseEntityChange({ entity: trigger.entity, changed });
      return parsed.ok && trigger.when(parsed.change);
    })
    .map((trigger) => `${pluginId}.${trigger.id}`);
}

/** The payload an entity trigger builds for a change, or why it could not. */
export type EntityTriggerPayloadResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Build a trigger's `trigger.payload` for a change: validate the change
 * against the entity's state, map it with the trigger's `toPayload`, then
 * validate the result against the trigger's `payloadSchema`. Any failure is
 * reported with a reason (the caller logs it and skips the firing) instead of
 * starting a run on a payload the trigger does not declare.
 */
export async function entityTriggerPayload<TState extends Record<string, unknown>>({
  trigger,
  changed,
}: {
  trigger: AnyEntityTriggerSpec<TState>;
  changed: EntityChanged;
}): Promise<EntityTriggerPayloadResult> {
  const parsedChange = parseEntityChange({ entity: trigger.entity, changed });
  if (!parsedChange.ok) return parsedChange;
  let mapped: unknown;
  try {
    mapped = await trigger.toPayload(parsedChange.change);
  } catch (error) {
    return {
      ok: false,
      reason: `toPayload threw: ${extractErrorMessage(error)}`,
    };
  }
  const parsed = trigger.payloadSchema.safeParse(mapped);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return {
      ok: false,
      reason: `the payload does not match the trigger's payloadSchema (${issues})`,
    };
  }
  if (!isRecord(parsed.data)) {
    return { ok: false, reason: "the payload is not an object" };
  }
  return { ok: true, payload: parsed.data };
}

/**
 * The registry definition of an entity-driven trigger: fired by the entity
 * change (no `hook`), with the no-op `setup` the registry requires so it
 * registers cleanly into the editor's trigger catalog.
 */
export function toTriggerDefinition<TState extends Record<string, unknown>>(
  spec: AnyEntityTriggerSpec<TState>,
): DefinedTrigger {
  return defineTrigger<unknown>({
    id: spec.id,
    label: spec.label,
    description: spec.description,
    category: spec.category,
    icon: spec.icon,
    payloadSchema: spec.payloadSchema,
    contextKey: spec.contextKey,
    contextKeyLabel: spec.contextKeyLabel,
    entityKind: spec.entity.kind,
    ...(spec.stillHolds
      ? {
          stillHolds: ({ state, payload }) => {
            const parsed = spec.entity.state.safeParse(state);
            return parsed.success
              ? (spec.stillHolds?.({ state: parsed.data, payload }) ?? true)
              : false;
          },
        }
      : {}),
    setup: makeEntityDrivenTriggerSetup<unknown, void>(),
  });
}
