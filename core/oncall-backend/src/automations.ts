import { z } from "zod";
import {
  defineAction,
  defineTrigger,
  dryRunPlan,
  dryRunProblems,
  type DefinedAction,
  type DefinedTrigger,
} from "@checkstack/automation-backend-api";
import { entityRef, entityRefArray } from "@checkstack/automation-common";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import {
  extractErrorMessage,
  configString,
  Versioned,
  unknownName,
} from "@checkstack/common";
import { ProblemsApi } from "@checkstack/problems-common";
import {
  oncallAccess,
  OncallApi,
  onCallChangedHook,
  onCallChangedPayloadSchema,
  pageAcknowledgedHook,
  pageAcknowledgedPayloadSchema,
  pageDeclinedHook,
  pageDeclinedPayloadSchema,
  pageEscalatedHook,
  pageEscalatedPayloadSchema,
  pageExpiredHook,
  pageExpiredPayloadSchema,
  pageOpenedHook,
  pageOpenedPayloadSchema,
} from "@checkstack/oncall-common";

// ─── Triggers (hook backed) ────────────────────────────────────────────

export const onCallTriggers: DefinedTrigger[] = [
  defineTrigger({
    id: "on_call_changed",
    label: "On-call changed",
    description:
      "Fires once when who is on call for a schedule changes: a handoff, an override or a schedule edit. Lists the systems the schedule answers for.",
    category: "On-call",
    icon: "PhoneCall",
    payloadSchema: onCallChangedPayloadSchema.extend({
      systemIds: entityRefArray("catalog.system"),
    }),
    hook: onCallChangedHook,
    // Names the schedule and the people on it, so the schedule counts too.
    reads: ({ payload: p }) => [
      { rule: catalogAccess.system.read, ids: p.systemIds },
      { rule: oncallAccess.schedule.read, ids: [p.scheduleId] },
    ],
    contextKey: ({ payload: p }) => p.scheduleId,
    contextKeyLabel: "schedule",
  }),
  defineTrigger({
    id: "page_opened",
    label: "On-call alert opened",
    description: "Fires when an on-call alert opens for a system.",
    category: "On-call",
    icon: "BellRing",
    payloadSchema: pageOpenedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageOpenedHook,
    requiredAccessRules: [oncallAccess.page.read],
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "on-call alert",
  }),
  defineTrigger({
    id: "page_acknowledged",
    label: "On-call alert acknowledged",
    description:
      "Fires when somebody acknowledges an on-call alert (in Checkstack, from a chat button, in a phone call or from Home).",
    category: "On-call",
    icon: "BellRing",
    payloadSchema: pageAcknowledgedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageAcknowledgedHook,
    requiredAccessRules: [oncallAccess.page.read],
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "on-call alert",
  }),
  defineTrigger({
    id: "page_declined",
    label: "On-call alert declined",
    description:
      "Fires when somebody declines an on-call alert on a phone call. The alert may move on at once; see On-call alert escalated.",
    category: "On-call",
    icon: "BellOff",
    payloadSchema: pageDeclinedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageDeclinedHook,
    requiredAccessRules: [oncallAccess.page.read],
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "on-call alert",
  }),
  defineTrigger({
    id: "page_escalated",
    label: "On-call alert escalated",
    description:
      "Fires when an on-call alert moved on to the next step, or started again from the first, because nobody answered in time or everyone reached declined (see the reason).",
    category: "On-call",
    icon: "BellRing",
    payloadSchema: pageEscalatedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageEscalatedHook,
    requiredAccessRules: [oncallAccess.page.read],
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "on-call alert",
  }),
  defineTrigger({
    id: "page_expired",
    label: "On-call alert expired",
    description:
      "Fires when nobody acknowledged an on-call alert after the last step of the last pass.",
    category: "On-call",
    icon: "BellOff",
    payloadSchema: pageExpiredPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageExpiredHook,
    requiredAccessRules: [oncallAccess.page.read],
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "on-call alert",
  }),
];

// ─── Actions ───────────────────────────────────────────────────────────

const pageSystemConfigSchema = z.object({
  systemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system whose people on call to alert.",
      details:
        "Pick a system or use a template such as {{ trigger.payload.systemId }}. The system must have a schedule attached (directly, through its group or through its team).",
      example: "{{ trigger.payload.systemId }}",
    },
  })
    .min(1)
    .max(200)
    .describe("The system to alert the people on call for")
    .meta({ title: "System" }),
  message: configString({
    "x-help": {
      summary: "What the alert says.",
      details: 'Leave empty for "On-call alert for <system>".',
    },
  })
    .max(300)
    .optional()
    .describe("Text of the alert")
    .meta({ title: "Message" }),
  problemId: configString({
    "x-help": {
      summary: "The problem the alert is about, to link it.",
      details:
        "An alert linked to a problem resolves when the problem closes and makes the person who answers its responder.",
      example: "{{ trigger.payload.problemId }}",
    },
  })
    .max(200)
    .optional()
    .describe("Problem to link the alert to")
    .meta({ title: "Problem" }),
});
export type PageSystemConfig = z.infer<typeof pageSystemConfigSchema>;

const assignProblemConfigSchema = z.object({
  problemId: configString({
    "x-help": {
      summary: "The problem to give a responder.",
      details:
        "The first person on call for the problem's system becomes its responder. Problems without a system, or whose system has nobody on call, fail the step.",
      example: "{{ trigger.payload.problemId }}",
    },
  })
    .min(1)
    .max(200)
    .describe("The problem to assign")
    .meta({ title: "Problem" }),
});
export type AssignProblemConfig = z.infer<typeof assignProblemConfigSchema>;

/** The first person on call in a who-is-on-call answer, if any. */
export function firstOnCallUser({
  current,
}: {
  current: ReadonlyArray<{
    user: { userId: string | null; name: string | null };
  }>;
}): { userId: string; name: string | null } | null {
  for (const shift of current) {
    if (shift.user.userId) {
      return { userId: shift.user.userId, name: shift.user.name };
    }
  }
  return null;
}

export function createOncallActions(): DefinedAction[] {
  const pageSystem = defineAction({
    id: "page_system",
    label: "Alert the people on call for a system",
    description:
      "Alert the people on call for a system now, even during quiet hours. The alert escalates until somebody acknowledges.",
    category: "On-call",
    icon: "BellRing",
    config: new Versioned({ version: 1, schema: pageSystemConfigSchema }),
    dryRun: async ({ config, rpcClient }) => {
      const oncall = rpcClient.forPlugin(OncallApi);
      let result: Awaited<ReturnType<typeof oncall.whoIsOnCallForSystem>>;
      try {
        result = await oncall.whoIsOnCallForSystem({
          systemId: config.systemId,
        });
      } catch (error) {
        return dryRunProblems({
          problems: [
            `Who is on call for ${config.systemId} could not be read: ${extractErrorMessage(error)}`,
          ],
        });
      }
      if (!result.attached) {
        return dryRunProblems({
          problems: [
            `Nobody is on call for ${config.systemId}: no schedule is attached.`,
          ],
        });
      }
      const names = result.current.map(
        (s) => s.user.name ?? unknownName({ thing: "user" }),
      );
      return dryRunPlan({
        summary: `Would alert ${names.length > 0 ? names.join(", ") : "nobody right now (nobody is on call, so the later steps are tried)"} for ${config.systemId}.`,
        payload: config,
      });
    },
    execute: async ({ config, rpcClient, logger }) => {
      try {
        const out = await rpcClient.forPlugin(OncallApi).pageSystem({
          systemId: config.systemId,
          message: config.message || undefined,
          problemId: config.problemId || undefined,
        });
        logger.info(
          `Automation alerted the people on call: alert ${out.pageId} (${out.created ? "new" : "existing"})`,
        );
        return { ok: true, externalId: out.pageId };
      } catch (error) {
        return { ok: false, error: extractErrorMessage(error) };
      }
    },
  });

  const assignProblem = defineAction({
    id: "assign_problem",
    label: "Assign the problem to whoever is on call",
    description:
      "Make the person who is on call for the problem's system its responder. Does not alert them.",
    category: "On-call",
    icon: "UserCheck",
    config: new Versioned({ version: 1, schema: assignProblemConfigSchema }),
    dryRun: async ({ config, rpcClient }) => {
      const problem = await rpcClient
        .forPlugin(ProblemsApi)
        .getProblem({ id: config.problemId })
        .catch(() => null);
      if (!problem) {
        return dryRunProblems({
          problems: [
            `Problem ${config.problemId} was not found or may not be read.`,
          ],
        });
      }
      if (!problem.systemId) {
        return dryRunProblems({
          problems: ["The problem is not about a system."],
        });
      }
      const answer = await rpcClient
        .forPlugin(OncallApi)
        .whoIsOnCallForSystem({ systemId: problem.systemId });
      const person = firstOnCallUser({ current: answer.current });
      if (!person) {
        return dryRunProblems({
          problems: ["Nobody is on call for the problem's system."],
        });
      }
      return dryRunPlan({
        summary: `Would make ${person.name ?? unknownName({ thing: "user" })} the responder of "${problem.title}".`,
        payload: { problemId: config.problemId, userId: person.userId },
      });
    },
    execute: async ({ config, rpcClient, logger }) => {
      try {
        const problem = await rpcClient
          .forPlugin(ProblemsApi)
          .getProblem({ id: config.problemId });
        if (!problem.systemId) {
          return {
            ok: false,
            error: "The problem is not about a system.",
          };
        }
        const answer = await rpcClient
          .forPlugin(OncallApi)
          .whoIsOnCallForSystem({ systemId: problem.systemId });
        const person = firstOnCallUser({ current: answer.current });
        if (!person) {
          return {
            ok: false,
            error:
              answer.unknownReason ??
              "Nobody is on call for the problem's system.",
          };
        }
        await rpcClient.forPlugin(ProblemsApi).setProblemResponder({
          id: config.problemId,
          userId: person.userId,
        });
        logger.info(
          `Automation assigned problem ${config.problemId} to ${person.userId}`,
        );
        return { ok: true, externalId: person.userId };
      } catch (error) {
        return { ok: false, error: extractErrorMessage(error) };
      }
    },
  });

  return [pageSystem, assignProblem];
}
