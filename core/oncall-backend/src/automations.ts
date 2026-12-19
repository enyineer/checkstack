import { z } from "zod";
import { configString, Versioned } from "@checkstack/backend-api";
import {
  defineAction,
  defineTrigger,
  dryRunPlan,
  dryRunProblems,
  entityRef,
  entityRefArray,
  type DefinedAction,
  type DefinedTrigger,
} from "@checkstack/automation-backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { extractErrorMessage } from "@checkstack/common";
import { ProblemsApi } from "@checkstack/problems-common";
import {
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
    contextKey: ({ payload: p }) => p.scheduleId,
    contextKeyLabel: "schedule",
  }),
  defineTrigger({
    id: "page_opened",
    label: "Page opened",
    description: "Fires when an on-call page is raised for a system.",
    category: "On-call",
    icon: "BellRing",
    payloadSchema: pageOpenedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageOpenedHook,
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "page",
  }),
  defineTrigger({
    id: "page_acknowledged",
    label: "Page acknowledged",
    description:
      "Fires when somebody acknowledges an on-call page (in Checkstack, from a chat button, in a phone call or from Home).",
    category: "On-call",
    icon: "BellRing",
    payloadSchema: pageAcknowledgedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageAcknowledgedHook,
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "page",
  }),
  defineTrigger({
    id: "page_declined",
    label: "Page declined",
    description:
      "Fires when somebody declines an on-call page on a phone call. The page may move on at once; see Page escalated.",
    category: "On-call",
    icon: "BellOff",
    payloadSchema: pageDeclinedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageDeclinedHook,
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "page",
  }),
  defineTrigger({
    id: "page_escalated",
    label: "Page escalated",
    description:
      "Fires when an on-call page moved on to the next level, or started the chain again, because nobody answered in time or everyone reached declined (see the reason).",
    category: "On-call",
    icon: "BellRing",
    payloadSchema: pageEscalatedPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageEscalatedHook,
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "page",
  }),
  defineTrigger({
    id: "page_expired",
    label: "Page expired",
    description:
      "Fires when nobody acknowledged an on-call page after the last level of the last pass.",
    category: "On-call",
    icon: "BellOff",
    payloadSchema: pageExpiredPayloadSchema.extend({
      systemId: entityRef("catalog.system"),
    }),
    hook: pageExpiredHook,
    contextKey: ({ payload: p }) => p.pageId,
    contextKeyLabel: "page",
  }),
];

// ─── Actions ───────────────────────────────────────────────────────────

const pageSystemConfigSchema = z.object({
  systemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system whose on-call people to page.",
      details:
        "Pick a system or use a template such as {{ trigger.payload.systemId }}. The system must have a schedule attached (directly, through its group or through its team).",
      example: "{{ trigger.payload.systemId }}",
    },
  })
    .min(1)
    .max(200)
    .describe("The system to page the on-call people of")
    .meta({ title: "System" }),
  message: configString({
    "x-help": {
      summary: "What the page says.",
      details: 'Leave empty for "On-call page for <system>".',
    },
  })
    .max(300)
    .optional()
    .describe("Text of the page")
    .meta({ title: "Message" }),
  problemId: configString({
    "x-help": {
      summary: "The problem the page is about, to link it.",
      details:
        "A page linked to a problem resolves when the problem closes and makes the person who answers its responder.",
      example: "{{ trigger.payload.problemId }}",
    },
  })
    .max(200)
    .optional()
    .describe("Problem to link the page to")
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
    label: "Page on-call for system",
    description:
      "Page the people on call for a system now. They are notified as a page (bypassing quiet hours and digests) and it escalates until somebody acknowledges.",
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
        (s) => s.user.name ?? s.user.userId ?? "someone",
      );
      return dryRunPlan({
        summary: `Would page ${names.length > 0 ? names.join(", ") : "nobody right now (a schedule gap: later levels are tried)"} for ${config.systemId}.`,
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
          `Automation paged on-call: page ${out.pageId} (${out.created ? "new" : "existing"})`,
        );
        return { success: true, externalId: out.pageId };
      } catch (error) {
        return { success: false, error: extractErrorMessage(error) };
      }
    },
  });

  const assignProblem = defineAction({
    id: "assign_problem",
    label: "Assign problem to on-call",
    description:
      "Make the person who is on call for the problem's system its responder. Does not page them.",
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
        summary: `Would make ${person.name ?? person.userId} the responder of "${problem.title}".`,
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
            success: false,
            error: "The problem is not about a system.",
          };
        }
        const answer = await rpcClient
          .forPlugin(OncallApi)
          .whoIsOnCallForSystem({ systemId: problem.systemId });
        const person = firstOnCallUser({ current: answer.current });
        if (!person) {
          return {
            success: false,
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
        return { success: true, externalId: person.userId };
      } catch (error) {
        return { success: false, error: extractErrorMessage(error) };
      }
    },
  });

  return [pageSystem, assignProblem];
}
