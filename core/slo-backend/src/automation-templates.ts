/**
 * Automation templates the SLO plugin contributes to the editor's template
 * gallery.
 *
 * Templates are for automations Checkstack does not already do. No
 * notification alert type covers ONE objective's error budget (the
 * weekly digest is a cross-objective summary, and triage only lists at-risk
 * objectives in the UI), so a per-objective low-budget warning is new.
 */
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "@checkstack/slo-common";
import { SLO_OUTCOME_IDS } from "./automation-outcomes";

const ERROR_BUDGET_BELOW = qualifiedCapabilityId({
  pluginMetadata,
  id: SLO_OUTCOME_IDS.errorBudgetBelow,
});

/** The threshold the template warns below, in percent of the budget. */
const LOW_BUDGET_PERCENT = 25;

export const warnOnLowErrorBudget = defineAutomationTemplate({
  id: "warn-on-low-error-budget",
  label: "Warn me when an SLO has little downtime left",
  description:
    "Notifies you as soon as an SLO of the systems you pick drops below 25% of its error budget, so you can slow down risky changes before the SLO is missed. Warns once per drop and again only after the budget recovered.",
  category: "SLO",
  icon: "Gauge",
  definition: {
    name: "Warn me when an SLO has little downtime left",
    description:
      "Notifies when an objective of the chosen systems drops below 25% of its error budget.",
    triggers: [
      {
        id: "budget_low",
        event: ERROR_BUDGET_BELOW,
        // The operator picks the systems whose objectives to watch.
        target: { systems: ["REPLACE_SYSTEM"] },
        // Each objective on its own: one warning per objective that drops.
        behavior: "each",
        config: { percent: LOW_BUDGET_PERCENT },
      },
    ],
    conditions: [],
    actions: [
      {
        id: "notify",
        action: automationPrimitiveIds.notifyUser,
        config: {
          userId: "REPLACE_USER",
          title: "SLO error budget is running low",
          body: `Only {{ trigger.payload.budgetRemainingPercent | default(0) }}% of the error budget of objective {{ trigger.payload.objectiveId }} is left (warning below ${LOW_BUDGET_PERCENT}%). Consider pausing risky deploys until it recovers.`,
          importance: "warning",
        },
      },
    ],
  },
});

/**
 * Tracks a low error budget as a problem: one problem per objective (its own
 * key), shown on the system's page and in Problems, closed by the same run
 * once the budget is back above the threshold. The SLO breach problem covers
 * an exhausted budget; this is the earlier warning, as a thread people follow.
 */
export const trackLowErrorBudgetAsProblem = defineAutomationTemplate({
  id: "track-low-error-budget-as-problem",
  label: "Open a problem while an SLO has little downtime left",
  description:
    "Opens a warning problem on the system when an SLO of the systems you pick drops below 25% of its error budget, and closes it once the budget is back above 25%. People who follow the system or the problem hear about it.",
  category: "SLO",
  icon: "Gauge",
  definition: {
    name: "Open a problem while an SLO has little downtime left",
    description:
      "Opens a problem when an objective of the chosen systems drops below 25% of its error budget and closes it when the budget recovers.",
    triggers: [
      {
        id: "budget_low",
        event: ERROR_BUDGET_BELOW,
        target: { systems: ["REPLACE_SYSTEM"] },
        behavior: "each",
        config: { percent: LOW_BUDGET_PERCENT },
      },
    ],
    conditions: [],
    actions: [
      {
        id: "open_problem",
        action: automationPrimitiveIds.openProblem,
        config: {
          title: "SLO error budget below %",
          severity: "warning",
          key: "error-budget:{{ trigger.payload.objectiveId }}",
          systemId: "{{ trigger.payload.systemId }}",
          summary:
            "Only {{ trigger.payload.budgetRemainingPercent | default(0) }}% of the error budget of objective {{ trigger.payload.objectiveId }} is left. Consider pausing risky deploys until it recovers.",
          facts: {
            budgetRemainingPercent: "{{ trigger.payload.budgetRemainingPercent | default(0) }}",
          },
        },
      },
      {
        id: "await_recovery",
        wait_until: {
          condition: {
            not: {
              outcome: {
                id: ERROR_BUDGET_BELOW,
                target: { subject: true },
                config: { percent: LOW_BUDGET_PERCENT },
              },
            },
          },
        },
      },
      {
        id: "close_problem",
        action: automationPrimitiveIds.closeProblem,
        config: {
          key: "error-budget:{{ trigger.payload.objectiveId }}",
          systemId: "{{ trigger.payload.systemId }}",
        },
      },
    ],
  },
});

/** Every template this plugin contributes, in gallery order. */
export const sloAutomationTemplates: AutomationTemplateInput[] = [
  warnOnLowErrorBudget,
  trackLowErrorBudgetAsProblem,
];
