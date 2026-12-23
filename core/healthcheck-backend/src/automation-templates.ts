/**
 * Automation templates the health-check plugin contributes to the editor's
 * template gallery.
 *
 * Templates are for automations Checkstack does not already do. Health-state
 * notifications (down, recovered, degraded for a while) come from the health
 * notification subscription, so there is no template that only notifies.
 * Templates that open incidents from health changes belong to the incident
 * plugin (their purpose is the incident), not here.
 */
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import { HEALTH_OUTCOME_IDS } from "./automation-outcomes";

const healthCheckId = (id: string) => qualifiedCapabilityId({ pluginMetadata, id });

const SYSTEM_BECOMES_UNHEALTHY = healthCheckId(HEALTH_OUTCOME_IDS.becomesUnhealthy);
const RUN_NOW = healthCheckId("run_now");

/** Former ids, from when automation-backend shipped these templates. */
const legacyId = (id: string) => `automation.${id}`;

/**
 * Outcomes of other plugins, named by id (this plugin does not depend on
 * their backends). On an instance without them the automation backend
 * withholds the template at boot; `scripts/automation-templates.test.ts`
 * validates it against the real outcomes.
 */
const MAINTENANCE_ENDS = "maintenance.maintenance_ends";
const INCIDENT_RESOLVED = "incident.incident_resolved";

/** The one system the re-check template is about (picked by the operator). */
const THE_SYSTEM = { systems: ["REPLACE_SYSTEM"] };

/**
 * Run a system's health check once, right away, when its maintenance window
 * ends or its incident is resolved, so its status reflects the fix at once
 * instead of after the next scheduled run.
 */
export const recheckAfterMaintenanceOrIncident = defineAutomationTemplate({
  id: "recheck-after-maintenance-or-incident",
  label: "Re-check a system when its maintenance ends or its incident is resolved",
  description:
    "Runs a health check on a system right after a maintenance window on it ends or an incident on it is resolved. The status is confirmed straight away instead of at the next scheduled run, so a system that is still broken is noticed at once.",
  category: "Health",
  icon: "RefreshCw",
  definition: {
    name: "Re-check a system when its maintenance ends or its incident is resolved",
    description:
      "Runs the chosen health check once when a maintenance window or an incident on the system ends.",
    triggers: [
      { id: "maintenance_ended", event: MAINTENANCE_ENDS, target: THE_SYSTEM },
      { id: "incident_resolved", event: INCIDENT_RESOLVED, target: THE_SYSTEM },
    ],
    conditions: [],
    actions: [
      {
        id: "recheck",
        action: RUN_NOW,
        config: {
          systemId: "REPLACE_SYSTEM",
          // Must be assigned to the system above.
          configurationId: "REPLACE_HEALTH_CHECK",
        },
      },
    ],
  },
});

/**
 * Have AI classify a degraded system's failure (fatal? what severity?), then
 * branch: page critically for fatal failures, otherwise log a note. Skips
 * systems in a maintenance window (planned work is not an emergency). Needs an
 * AI connection.
 */
export const aiSeverityEscalation = defineAutomationTemplate({
  id: "ai-severity-escalation",
  legacyIds: [legacyId("ai-severity-escalation")],
  label: "AI severity escalation",
  description:
    "When a system you pick becomes degraded or unhealthy, an AI classifies whether the failure is fatal and assigns a severity. Fatal failures page a responder critically, while non-fatal degradations are logged as an informational note. Systems in maintenance are skipped.",
  category: "Alerting",
  icon: "Siren",
  definition: {
    name: "Escalate by AI-classified severity",
    description:
      "Classify a degraded system's failure with AI, then page critically when fatal or log an informational note otherwise.",
    triggers: [
      {
        event: SYSTEM_BECOMES_UNHEALTHY,
        // The operator picks the systems (a group, a team, single systems).
        target: { groups: ["REPLACE_GROUP"] },
        behavior: "each",
        // Degraded counts too, as with the former "system degraded" event.
        config: { includeDegraded: true },
      },
    ],
    // Per system (the run is about the system that changed): planned work
    // never pages anyone.
    conditions: ["!health.system.in_maintenance"],
    actions: [
      {
        id: "classify",
        action: automationPrimitiveIds.aiAnalyze,
        config: {
          connectionId: "REPLACE_AI_CONNECTION",
          prompt:
            "A monitored system named '{{ trigger.payload.systemName | default(trigger.payload.systemId) }}' (id {{ trigger.payload.systemId }}) just changed health status from {{ trigger.payload.previousStatus }} to {{ trigger.payload.newStatus }}. Of its {{ trigger.payload.totalChecks }} health checks, {{ trigger.payload.healthyChecks }} are currently healthy. Classify this degradation: determine whether the failure is fatal (service-impacting) and assign an overall severity. Base your judgment on how many checks are failing relative to the total and the transition between statuses.",
          outputFields: [
            {
              key: "fatal",
              type: "boolean",
              description: "true if this outage is service-impacting / fatal",
            },
            {
              key: "severity",
              type: "enum",
              description: "Overall severity of the degradation",
              options: ["critical", "high", "medium", "low"],
            },
          ],
        },
      },
      {
        choose: [
          {
            when: "artifacts.classify.analysis.data.fatal == true",
            sequence: [
              {
                id: "page",
                action: automationPrimitiveIds.notifyUser,
                config: {
                  userId: "REPLACE_USER",
                  title: "FATAL: {{ trigger.payload.systemName | default(trigger.payload.systemId) }} degraded",
                  body: "AI classified this degradation as fatal with severity {{ artifacts.classify.analysis.data.severity }}. Summary: {{ artifacts.classify.analysis.summary }}",
                  importance: "critical",
                },
              },
            ],
          },
        ],
        else: [
          {
            id: "record",
            action: automationPrimitiveIds.log,
            config: {
              message:
                "Non-fatal degradation on {{ trigger.payload.systemName | default(trigger.payload.systemId) }} (severity {{ artifacts.classify.analysis.data.severity }})",
              level: "info",
            },
          },
        ],
      },
    ],
  },
});

/** Every template this plugin contributes, in gallery order. */
export const healthCheckAutomationTemplates: AutomationTemplateInput[] = [
  recheckAfterMaintenanceOrIncident,
  aiSeverityEscalation,
];
