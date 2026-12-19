/**
 * Compile registered outcomes onto the existing trigger primitives
 * (docs: developer-guide/backend/automations/extending.md, outcomes).
 *
 * For every outcome that survived validation (condition-only state outcomes
 * are skipped: they have no trigger):
 *
 *   1. A normal entity-driven `TriggerDefinition` is registered under the
 *      outcome's qualified id (`config = params`, outcome payload schema,
 *      `contextKey = entity id`) with an `outcome` descriptor, which
 *      `listTriggers` serves as `TriggerInfo.outcome` and which makes the
 *      dispatch path run the outcome gate instead of `evaluateConfig`.
 *   2. A change deriver for the outcome's entity kind routes changes of that
 *      kind to the trigger: a state outcome on every real change (rising AND
 *      falling, the falling edge re-arms latches and cancels dwells), an event
 *      outcome on every change. The param-specific edge test runs in Stage 2
 *      (`dispatch/outcome-gate.ts`), where the automation's params are known.
 *
 * Runs in `afterPluginsReady`, after `outcomeRegistry.validate` (the entity
 * kinds are only complete then) and before template validation (a template
 * may use an outcome trigger).
 */
import { z } from "zod";
import type { Logger } from "@checkstack/backend-api";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import {
  entityRef,
  RUN_SUBJECT_KINDS,
  TargetDimensionSchema,
} from "@checkstack/automation-common";

import { defineTrigger, type DefinedTriggerOf, type TriggerOutcomeDescriptor } from "@checkstack/automation-backend-api";
import { makeEntityDrivenTriggerSetup } from "@checkstack/automation-backend-api";
import type { ChangeDeriverRegistry } from "../entity/change-derivers";
import type { TriggerRegistry } from "../trigger-registry";
import type { CatalogOutcome } from "./outcome-registry";

/**
 * The fields the outcome gate adds to every outcome trigger payload. The
 * entity kind's domain payload (its `toPayload`) is spread in as well, so the
 * schema is open.
 */
export const OutcomeTriggerPayloadSchema = z
  .object({
    entity: z
      .object({ kind: z.string(), id: z.string() })
      .optional()
      .describe(
        "The entity instance whose change fired the trigger. Absent when a target membership change fired it.",
      ),
    outcome: z
      .object({ id: z.string(), params: z.unknown() })
      .describe("The outcome and the parameters this automation configured."),
    target: z
      .object({ matchedBy: z.array(TargetDimensionSchema) })
      .describe("Which target dimensions matched the instance's systems."),
    anchor: z
      .object({
        systemIds: z
          .array(entityRef(RUN_SUBJECT_KINDS.system))
          .describe("The systems the changed instance is about, as the target matched them."),
        environmentId: entityRef(RUN_SUBJECT_KINDS.environment)
          .optional()
          .describe("The instance's environment, for per-environment outcomes."),
      })
      .optional()
      .describe(
        "Where the changed instance sits in the target. The run's subject (\"This run's system\") comes from it. Absent when a target membership change fired the trigger.",
      ),
    members: z
      .object({ holding: z.number().int(), total: z.number().int() })
      .optional()
      .describe(
        "For behavior first / all: how many targeted instances hold, out of how many.",
      ),
  })
  .passthrough();

export type OutcomeTriggerPayload = z.infer<typeof OutcomeTriggerPayloadSchema>;

/** The `TriggerInfo.outcome` descriptor (plus internal flags) of an outcome. */
export function outcomeDescriptor(
  outcome: CatalogOutcome,
): TriggerOutcomeDescriptor {
  return {
    domain: outcome.domain,
    entityKind: outcome.entityKind,
    noun: outcome.noun === undefined ? undefined : resolveText(outcome.noun),
    shape: outcome.shape,
    targetDimensions: [...outcome.targetDimensions],
    conditionLabel:
      outcome.shape === "state" && outcome.conditionLabel !== undefined
        ? resolveText(outcome.conditionLabel)
        : undefined,
    supportsAggregate:
      outcome.shape === "state" && typeof outcome.instancesFor === "function",
    supportsHeldSince:
      outcome.shape === "state" && typeof outcome.heldSince === "function",
  };
}

/** The trigger definition an outcome compiles to (local id = outcome id). */
export function outcomeTriggerDefinition(
  outcome: CatalogOutcome,
): DefinedTriggerOf<OutcomeTriggerPayload, unknown> {
  return defineTrigger<OutcomeTriggerPayload, unknown>({
    id: outcome.id,
    label: outcome.label,
    description: outcome.description ?? outcome.label,
    category: outcome.domain,
    icon: outcome.icon,
    payloadSchema: OutcomeTriggerPayloadSchema,
    config: outcome.params,
    contextKey: ({ payload }) => payload.entity?.id,
    contextKeyLabel: outcome.entityKind,
    // The anchor is a list; most outcomes anchor an instance to one system.
    providesSubject: outcome.subjectCardinality ?? "one",
    setup: makeEntityDrivenTriggerSetup<OutcomeTriggerPayload, unknown>(),
    outcome: outcomeDescriptor(outcome),
  });
}

/**
 * Register the trigger + change deriver of every outcome. An outcome whose
 * qualified id collides with an already registered trigger is skipped and
 * reported (the plain trigger keeps its id).
 */
export function compileOutcomes({
  outcomes,
  triggerRegistry,
  changeDerivers,
  logger,
}: {
  outcomes: ReadonlyArray<CatalogOutcome>;
  triggerRegistry: TriggerRegistry;
  changeDerivers: ChangeDeriverRegistry;
  logger: Logger;
}): { compiled: string[]; skipped: Array<{ qualifiedId: string; reason: string }> } {
  const compiled: string[] = [];
  const skipped: Array<{ qualifiedId: string; reason: string }> = [];
  for (const outcome of outcomes) {
    // A condition-only state outcome has no trigger (and so no deriver): it
    // is evaluated only by the outcome condition, straight off the registry.
    if (outcome.shape === "state" && outcome.conditionOnly === true) continue;
    if (triggerRegistry.hasTrigger(outcome.qualifiedId)) {
      const reason = `a trigger with id "${outcome.qualifiedId}" is already registered`;
      logger.error(
        `❌ Automation outcome "${outcome.qualifiedId}" not compiled: ${reason}.`,
      );
      skipped.push({ qualifiedId: outcome.qualifiedId, reason });
      continue;
    }
    try {
      triggerRegistry.register(
        outcomeTriggerDefinition(outcome),
        { pluginId: outcome.ownerPluginId },
      );
    } catch (error) {
      const reason = extractErrorMessage(error);
      logger.error(
        `❌ Automation outcome "${outcome.qualifiedId}" not compiled: ${reason}`,
      );
      skipped.push({ qualifiedId: outcome.qualifiedId, reason });
      continue;
    }
    const eventIds = [outcome.qualifiedId];
    changeDerivers.register({
      owner: { pluginId: outcome.ownerPluginId },
      kind: outcome.entityKind,
      derive:
        outcome.shape === "event"
          ? () => eventIds
          : (changed) =>
              // A state outcome can only change when the entity was created,
              // deleted, or a field changed. Both edges route: the gate decides.
              changed.prev === null ||
              changed.next === null ||
              changed.changedFields.length > 0
                ? eventIds
                : [],
    });
    compiled.push(outcome.qualifiedId);
  }
  return { compiled, skipped };
}
