/**
 * Router glue for outcomes and targets, kept out of `router.ts` so it is
 * testable with fakes: the save-time target RLAC gate of create / update, the
 * `listOutcomes` catalog, and the outcome checks of `checkEvent`.
 */
import { isDeepStrictEqual } from "node:util";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { resolveOptionalText, resolveText } from "@checkstack/common";
import type {
  AutomationDefinition,
  EntityChanged,
  OutcomeInfo,
  Trigger,
} from "@checkstack/automation-common";

import type { DispatchDeps, LoadedAutomation } from "../dispatch/types";
import { parseOutcomeParams } from "../dispatch/outcome-gate";
import { deriveTriggerId } from "../dispatch/trigger-subscriber";
import {
  buildMemberChanges,
  explainOutcomeTrigger,
  type FieldTransition,
  type OutcomeCheckSource,
  type OutcomeTriggerExplanation,
} from "../explain/outcome-explain";
import type { CatalogOutcome, OutcomeRegistry } from "./outcome-registry";
import type { TargetReader } from "@checkstack/automation-backend-api";
import {
  collectTargetReadabilityIssues,
  targetIdKeys,
  type TargetCheckIssue,
} from "./target-save-checks";
import type { TargetProviderLookup } from "./target-resolver";

/** Message of the BAD_REQUEST a blocked save throws. */
export function formatTargetIssues(issues: ReadonlyArray<TargetCheckIssue>): string {
  return issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
}

/**
 * Save-time target RLAC for create / update: every target id must exist and
 * be readable by the caller. Throws BAD_REQUEST (with `data.issues`) listing
 * every problem. On update pass the stored definition: ids it already held
 * that have since been deleted are tolerated.
 *
 * Without a reader (no target providers, or no caller) there is nothing to
 * check against and the gate passes; dispatch fails closed instead.
 */
export async function assertTargetsReadable({
  definition,
  previous,
  providers,
  reader,
}: {
  definition: AutomationDefinition;
  previous?: AutomationDefinition;
  providers: TargetProviderLookup | undefined;
  reader: TargetReader | undefined;
}): Promise<void> {
  if (!providers || !reader) return;
  const issues = await collectTargetReadabilityIssues({
    definition,
    providers,
    reader,
    tolerateUnknownIds: previous ? targetIdKeys(previous) : undefined,
  });
  if (issues.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: `The automation targets systems you cannot use: ${formatTargetIssues(issues)}`,
    data: { issues },
  });
}

/** One outcome as the `listOutcomes` catalog serves it. */
export function toOutcomeInfo({
  outcome,
  hasTrigger,
}: {
  outcome: CatalogOutcome;
  hasTrigger: boolean;
}): OutcomeInfo {
  const state = outcome.shape === "state" ? outcome : undefined;
  const aggregate = state !== undefined && typeof outcome.instancesFor === "function";
  return {
    qualifiedId: outcome.qualifiedId,
    label: resolveText(outcome.label),
    description: resolveOptionalText(outcome.description),
    ...(outcome.keywords && outcome.keywords.length > 0
      ? { keywords: outcome.keywords.map((keyword) => resolveText(keyword)) }
      : {}),
    conditionLabel:
      state?.conditionLabel === undefined ? undefined : resolveText(state.conditionLabel),
    domain: outcome.domain,
    entityKind: outcome.entityKind,
    shape: outcome.shape,
    ownerPluginId: outcome.ownerPluginId,
    targetDimensions: [...outcome.targetDimensions],
    conditionOnly: !hasTrigger,
    condition: state?.conditionLabel !== undefined && aggregate,
    behaviors: aggregate ? ["each", "first", "all"] : ["each"],
    supportsAggregate: aggregate,
    supportsHeldSince: typeof state?.heldSince === "function",
    paramsSchema: outcome.paramsJsonSchema,
  };
}

export function listOutcomeInfos({
  outcomes,
  hasTrigger,
}: {
  outcomes: Pick<OutcomeRegistry, "getOutcomes">;
  hasTrigger: (qualifiedId: string) => boolean;
}): OutcomeInfo[] {
  return outcomes
    .getOutcomes()
    .map((outcome) =>
      toOutcomeInfo({ outcome, hasTrigger: hasTrigger(outcome.qualifiedId) }),
    );
}

// ─── checkEvent ───────────────────────────────────────────────────────────

/** Reads the outcome checks need, injected by the router (fakes in tests). */
export interface OutcomeCheckReads {
  /** Recent transitions of one instance, newest first. */
  loadTransitions(input: { kind: string; entityId: string }): Promise<FieldTransition[]>;
}

/** A member picked in the editor ("check the event this system would see"). */
export interface PickedMember {
  systemId: string;
  environmentId?: string;
}

function entityOf(
  payload: Record<string, unknown>,
): { kind: string; id: string } | undefined {
  const entity = payload.entity;
  if (typeof entity !== "object" || entity === null) return undefined;
  const { kind, id } = entity as Record<string, unknown>;
  return typeof kind === "string" && typeof id === "string" ? { kind, id } : undefined;
}

/**
 * Whether `payload` is a recorded firing of `trigger`'s outcome with the
 * settings the trigger has now. The member's own prev / next are not stored,
 * so its state now cannot tell; the record can.
 */
export function isRecordedFiring({
  payload,
  outcomeId,
  params,
}: {
  payload: Record<string, unknown>;
  outcomeId: string;
  /** The trigger's settings now, defaults filled in as the record has them. */
  params: unknown;
}): boolean {
  const fired = z
    .object({ id: z.string(), params: z.unknown() })
    .safeParse(payload.outcome);
  return (
    fired.success &&
    fired.data.id === outcomeId &&
    isDeepStrictEqual(fired.data.params, params)
  );
}

/**
 * A realistic change for one instance: its current state and its last recorded
 * change. An event outcome ("Incident opened") is about one moment, which is
 * rarely the last change, so it gets the newest change that WAS such an event.
 */
async function memberChange({
  deps,
  reads,
  outcome,
  params,
  instanceId,
}: {
  deps: DispatchDeps;
  reads: OutcomeCheckReads;
  outcome: CatalogOutcome;
  params: unknown;
  instanceId: string;
}): Promise<EntityChanged | undefined> {
  const kind = outcome.entityKind;
  const read = deps.entityResolverFor?.(kind);
  if (!read) return undefined;
  const states = await read([instanceId]);
  const current = states[instanceId];
  if (!current) return undefined;
  const transitions = await reads.loadTransitions({ kind, entityId: instanceId });
  const changes = buildMemberChanges({ kind, instanceId, current, transitions });
  if (outcome.shape !== "event") return changes[0];
  return (
    changes.find((changed) => {
      try {
        return outcome.matches({ changed, params });
      } catch {
        return false;
      }
    }) ?? changes[0]
  );
}

/**
 * The outcome check of every outcome trigger among `triggers`, keyed by
 * trigger id, plus (when a member was picked) the payload that member's
 * event would carry. The source per trigger:
 *
 *   - a picked member: its instance (in the picked environment), its current
 *     state as `next` and its last recorded change as `prev`;
 *   - else the payload's `entity` (a recorded run / provided payload): that
 *     instance as it is NOW (the run's own prev / next are not stored);
 *   - else no member (a sample, or a run fired by a membership change).
 */
export async function buildOutcomeChecks({
  deps,
  reads,
  automation,
  triggers,
  payload,
  member,
}: {
  deps: DispatchDeps;
  reads: OutcomeCheckReads;
  automation: LoadedAutomation;
  triggers: ReadonlyArray<Trigger>;
  payload: Record<string, unknown>;
  member?: PickedMember;
}): Promise<{
  checks: Map<string, OutcomeTriggerExplanation>;
  memberPayload?: Record<string, unknown>;
}> {
  const checks = new Map<string, OutcomeTriggerExplanation>();
  let memberPayload: Record<string, unknown> | undefined;
  const outcomes = deps.outcomes;
  if (!outcomes) return { checks };

  for (const trigger of triggers) {
    const outcome = outcomes.outcomes.getOutcome(trigger.event);
    if (!outcome || !deps.registries.triggers.getTrigger(trigger.event)?.outcome) {
      continue;
    }
    const triggerId = trigger.id ?? deriveTriggerId(trigger);
    // Settings that cannot be read are reported by the check itself.
    const params = await parseOutcomeParams(outcome, trigger.config).catch(
      () => {},
    );
    let source: OutcomeCheckSource;
    if (member) {
      const instanceId = await outcome.latestInstanceFor({
        systemId: member.systemId,
        environmentId: member.environmentId,
      });
      const changed = instanceId
        ? await memberChange({ deps, reads, outcome, params, instanceId })
        : undefined;
      const noun = outcome.noun === undefined ? "data" : resolveText(outcome.noun);
      source = changed
        ? { kind: "change", changed }
        : {
            kind: "none",
            title: "There is nothing to check for this system yet",
            note: `It has no ${noun}${member.environmentId ? " in that environment" : ""} that this trigger could look at.`,
          };
      if (changed && memberPayload === undefined) {
        memberPayload = {
          ...payload,
          entity: { kind: changed.kind, id: changed.id },
          outcome: { id: outcome.qualifiedId, params: trigger.config ?? {} },
          target: { matchedBy: [] },
          // The run would be about the picked system, not the sample's.
          anchor: {
            systemIds: [member.systemId],
            ...(member.environmentId ? { environmentId: member.environmentId } : {}),
          },
        };
      }
    } else {
      const entity = entityOf(payload);
      const changed =
        entity && entity.kind === outcome.entityKind
          ? await memberChange({ deps, reads, outcome, params, instanceId: entity.id })
          : undefined;
      source = changed
        ? {
            kind: "change",
            changed,
            occurred: isRecordedFiring({
              payload,
              outcomeId: outcome.qualifiedId,
              params,
            }),
          }
        : {
            kind: "none",
            note: entity
              ? "What the event was about no longer exists."
              : "This event (a sample, or a target membership change) is about the whole target, not one member.",
          };
    }
    checks.set(
      triggerId,
      await explainOutcomeTrigger({ deps, automation, trigger, triggerId, source }),
    );
  }
  return { checks, memberPayload };
}
