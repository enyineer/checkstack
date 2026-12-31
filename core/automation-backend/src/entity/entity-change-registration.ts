/**
 * What `defineEntity` registers with the change-deriver registry for one
 * entity: the deriver that fires its triggers, its kind-level domain payload
 * (outcome triggers) and one validated payload builder per trigger.
 *
 * A pure function so every caller that wires an entity by hand (the template
 * scenario harness) registers EXACTLY what the extension point does.
 */
import type { EntityChanged } from "@checkstack/automation-common";

import type { EntityChangePayloadMapper } from "@checkstack/automation-backend-api";
import type { ChangeDeriverRegistry } from "./change-derivers";
import { deriveEntityTriggerEvents, entityTriggerPayload, type AnyEntityTriggerSpec } from "@checkstack/automation-backend-api";
import { parseEntityChange, type EntityType } from "@checkstack/automation-backend-api";

export function entityChangeRegistration<
  TState extends Record<string, unknown>,
>({
  pluginId,
  entity,
  triggers,
  toPayload,
}: {
  /** The plugin that owns the entity (qualifies its trigger ids). */
  pluginId: string;
  entity: EntityType<TState>;
  triggers: ReadonlyArray<AnyEntityTriggerSpec<TState>>;
  /** The kind's domain payload, used by outcome triggers. */
  toPayload?: EntityChangePayloadMapper<TState>;
}): Parameters<ChangeDeriverRegistry["register"]>[0] {
  for (const trigger of triggers) {
    if (trigger.entity.kind !== entity.kind) {
      throw new Error(
        `defineEntity: kind "${entity.kind}" declares trigger "${trigger.id}", which is defined for entity kind "${trigger.entity.kind}"`,
      );
    }
  }
  return {
    owner: { pluginId },
    kind: entity.kind,
    derive: (changed) =>
      deriveEntityTriggerEvents({ pluginId, triggers, changed }),
    toPayload: toPayload
      ? async (changed) => {
          const parsed = parseEntityChange({ entity, changed });
          return parsed.ok
            ? { ok: true, payload: await toPayload(parsed.change) }
            : parsed;
        }
      : undefined,
    triggerPayloads: new Map(
      triggers.map((trigger) => [
        `${pluginId}.${trigger.id}`,
        (changed: EntityChanged) => entityTriggerPayload({ trigger, changed }),
      ]),
    ),
  };
}
