/**
 * Automation templates the SLO plugin contributes to the editor's template
 * gallery.
 *
 * Templates are for automations Checkstack does not already do. No
 * notification subscription alerts on ONE objective's error budget (the
 * weekly digest is a cross-objective summary, and triage only lists at-risk
 * objectives in the UI), so a per-objective low-budget warning is new.
 */
import {
  automationPrimitiveIds,
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-backend";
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
  name: "Warn me when an SLO's error budget runs low",
  description:
    "Notifies you as soon as an SLO of the systems you pick drops below 25% of its error budget, so you can slow down risky changes before the objective is breached. Warns once per drop and again only after the budget recovered.",
  category: "SLO",
  icon: "Gauge",
  definition: {
    name: "Warn me when an SLO's error budget runs low",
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

/** Every template this plugin contributes, in gallery order. */
export const sloAutomationTemplates: AutomationTemplateInput[] = [
  warnOnLowErrorBudget,
];
