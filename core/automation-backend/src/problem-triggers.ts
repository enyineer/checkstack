/**
 * Automation triggers on the problem lifecycle: opened, recovered, flapping,
 * closed, escalated and no longer silenced. The problems platform emits one
 * `problemHooks` hook per lifecycle event from its outbox, and these triggers
 * ride them.
 *
 * automation-backend owns them because the problems platform cannot import
 * automation-backend (automation already depends on problems for its own
 * problem kinds), so the hooks and the payload schema live in
 * `@checkstack/problems-common` and only the trigger wiring lives here.
 */
import { entityRef, RUN_SUBJECT_KINDS } from "@checkstack/automation-common";
import {
  PROBLEM_TRIGGER_EVENTS,
  problemsAccess,
  ProblemTriggerPayloadSchema,
  problemHooks,
  type ProblemGate,
  type ProblemTriggerEvent,
  type ProblemTriggerPayload,
} from "@checkstack/problems-common";
import {
  defineTrigger,
  type DefinedTrigger,
  type RunAsRequirement,
} from "@checkstack/automation-backend-api";
import type { ProblemGateReader } from "@checkstack/problems-backend-api";
import { qualifyResourceType } from "@checkstack/common";
import { systemRule } from "./dispatch/run-as";

/** Local trigger ids (`automation.<id>` once registered). */
export const PROBLEM_TRIGGER_IDS: Readonly<Record<ProblemTriggerEvent, string>> = {
  opened: "problem_opened",
  recovered: "problem_recovered",
  flapping: "problem_flapping",
  resolved: "problem_resolved",
  escalated: "problem_escalated",
  unmuted: "problem_unmuted",
};

/**
 * The payload as an automation sees it: the problems platform's schema with
 * `systemId` marked as a catalog system, so a run is about the problem's
 * system (targets and "This run's system" work) and platform problems
 * (no system) have no subject.
 */
export const problemTriggerPayloadSchema = ProblemTriggerPayloadSchema.extend({
  systemId: entityRef(RUN_SUBJECT_KINDS.system)
    .nullable()
    .describe("The catalog system the problem is about, null for platform problems."),
});

const LABELS: Readonly<Record<ProblemTriggerEvent, { label: string; description: string }>> = {
  opened: {
    label: "Problem opened",
    description:
      "Fires when a new problem opens: a health check starts failing, an anomaly, a missed SLO, an offline satellite or any other problem kind. Fires even while its notifications are muted.",
  },
  recovered: {
    label: "Problem recovered",
    description:
      "Fires when a problem passes again and starts its recovery time. It may still fail again before it closes; use Problem resolved for \"it is over\". It does not fire for each pass of a problem that goes on and off.",
  },
  flapping: {
    label: "Problem keeps coming back",
    description: "Fires when a problem comes back soon after it closed.",
  },
  resolved: {
    label: "Problem resolved",
    description:
      "Fires when a problem is over: nothing failed for its recovery time (a longer one when it kept coming back).",
  },
  escalated: {
    label: "Problem escalated",
    description: "Fires when an open problem's severity rises, e.g. from warning to critical.",
  },
  unmuted: {
    label: "Problem no longer silenced",
    description:
      "Fires when a maintenance window or an incident that silenced a problem ends while the problem is still there.",
  },
};

/** What a kind's read gate asks for, as requirements on a service account. */
function gateRequirements({
  gate,
  gateId,
}: {
  gate: ProblemGate;
  gateId: string;
}): RunAsRequirement[] {
  if ("all" in gate) {
    return gate.all.flatMap((sub) => gateRequirements({ gate: sub, gateId }));
  }
  const { rule } = gate;
  if (gate.by === "rule") return [{ rule, ids: [gateId], globalRule: true }];
  const ownType =
    gate.resourceType ===
    qualifyResourceType({ pluginId: rule.pluginId, resource: rule.resource });
  return [
    { rule, ids: [gateId], ...(ownType ? {} : { parentType: gate.resourceType }) },
  ];
}

/**
 * Who may read a problem is up to its kind, so an event needs what opening the
 * problem needs, and its system. Without a known gate only an account that
 * administers problems gets it.
 */
function problemReads({
  payload,
  gates,
}: {
  payload: Pick<ProblemTriggerPayload, "kindId" | "key" | "systemId">;
  gates: ProblemGateReader;
}): RunAsRequirement[] {
  const found = gates.gateOf({ kindId: payload.kindId, key: payload.key });
  const system: RunAsRequirement[] = payload.systemId
    ? [{ rule: systemRule("read"), ids: [payload.systemId] }]
    : [];
  return [
    ...system,
    ...(found
      ? gateRequirements(found)
      : [
          {
            rule: problemsAccess.settings,
            ids: [payload.kindId],
            globalRule: true as const,
          },
        ]),
  ];
}

function problemTrigger({
  event,
  gates,
}: {
  event: ProblemTriggerEvent;
  gates: ProblemGateReader;
}) {
  return defineTrigger<ProblemTriggerPayload>({
    id: PROBLEM_TRIGGER_IDS[event],
    // `problem_closed` was renamed `problem_resolved` before 1.0; stored
    // automations were rewritten by a migration, a GitOps file that still names
    // the old id keeps resolving.
    ...(event === "resolved" ? { aliases: ["problem_closed"] } : {}),
    label: LABELS[event].label,
    description: LABELS[event].description,
    category: "Problems",
    // A problem opening or closing is an outcome users care about, so the
    // editor lists these next to the outcomes, not under the advanced events.
    pickerGroup: "outcomes",
    icon: "TriangleExclamationPoint",
    payloadSchema: problemTriggerPayloadSchema,
    hook: problemHooks[event],
    reads: ({ payload }) => problemReads({ payload, gates }),
    // Per problem: windows count per problem, and `wait_for_trigger` on
    // Problem resolved resumes for the same problem that opened the run.
    contextKey: ({ payload }) => payload.problemId,
    contextKeyLabel: "problem",
  });
}

/** Every problem lifecycle trigger, in lifecycle order. */
export function createProblemTriggers({
  gates,
}: {
  gates: ProblemGateReader;
}): DefinedTrigger[] {
  return PROBLEM_TRIGGER_EVENTS.map((event) => problemTrigger({ event, gates }));
}
