/**
 * Templates for the problem lifecycle triggers (`problem-triggers.ts`).
 *
 * Notifications already tell followers that a problem opened, so these
 * templates do what a notification cannot: an AI first look at a critical
 * problem before anyone opens it.
 */
import {
  defineAutomationTemplate,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";

export const aiTriageCriticalProblem = defineAutomationTemplate({
  id: "ai-triage-critical-problem",
  name: "AI first look at a critical problem",
  description:
    "When a critical problem opens (any kind: a failing health check, an anomaly, a breached SLO, ...), the AI looks at it and at its system, and sends a responder a one-line summary and a suggested first step with a link to the problem.",
  category: "Problems",
  icon: "TriangleExclamationPoint",
  definition: {
    name: "AI first look at a critical problem",
    description:
      "Summarizes a newly opened critical problem with AI and notifies a responder.",
    triggers: [
      {
        event: automationPrimitiveIds.problemOpened,
        // Only critical problems; drop the filter to look at every new problem.
        filter: "trigger.payload.severity == 'critical'",
      },
    ],
    conditions: [],
    // One run per problem at a time.
    mode: "single",
    concurrency_scope: "context_key",
    actions: [
      {
        id: "triage",
        action: automationPrimitiveIds.aiAnalyze,
        config: {
          connectionId: "REPLACE_AI_CONNECTION",
          prompt:
            "A critical problem just opened: \"{{ trigger.payload.title }}\" ({{ trigger.payload.kindLabel }}, problem id {{ trigger.payload.problemId }}). Summary: {{ trigger.payload.summary | default('none') }}. Read the problem with your problem tools (its evidence and earlier occurrences) and check the system's current health and recent incidents. Then write a short, factual summary for the on-call responder and one concrete first step. Base it only on what you found.",
          outputFields: [
            {
              key: "summary_line",
              type: "string",
              description: "One plain-language line: what is wrong and how bad it is.",
            },
            {
              key: "first_step",
              type: "string",
              description: "One concrete first step for the responder.",
            },
          ],
        },
      },
      {
        id: "notify",
        action: automationPrimitiveIds.notifyUser,
        config: {
          userId: "REPLACE_USER",
          title: "Critical problem: {{ trigger.payload.title }}",
          body: "{{ artifacts.triage.analysis.data.summary_line }}\n\nFirst step: {{ artifacts.triage.analysis.data.first_step }}\n\nProblem: {{ trigger.payload.href }}",
          importance: "critical",
        },
      },
    ],
  },
});

/** Every template automation-backend contributes for problems. */
export const problemAutomationTemplates: AutomationTemplateInput[] = [aiTriageCriticalProblem];
