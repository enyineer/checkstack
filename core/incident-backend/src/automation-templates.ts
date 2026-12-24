/**
 * Automation templates the incident plugin contributes to the editor's
 * template gallery: opening and resolving incidents automatically, and an AI
 * summary of new incidents.
 *
 * Templates are for automations Checkstack does not already do. Incident
 * lifecycle notifications reach everyone who follows the incident or a system,
 * so there is no template that only notifies about an incident.
 *
 * The auto-incident templates react to the health-check plugin's outcomes
 * ("System becomes unhealthy"). They name those ids as strings (this plugin
 * does not depend on the health-check plugin); the automation backend
 * withholds them at boot on an instance without it, and
 * `scripts/automation-templates.test.ts` validates them against the real
 * outcomes (`scripts/automation-template-scenarios.test.ts` runs them).
 */
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "@checkstack/incident-common";
import { incidentCreatedTrigger } from "./automations";

const incidentId = (id: string) => qualifiedCapabilityId({ pluginMetadata, id });

const INCIDENT_CREATE = incidentId("create");
const INCIDENT_RESOLVE = incidentId("resolve");
const INCIDENT_CREATED = incidentId(incidentCreatedTrigger.id);

/** Health-check outcome (owned by the health-check plugin). */
const SYSTEM_BECOMES_UNHEALTHY = "healthcheck.system_becomes_unhealthy";

/**
 * The systems the template watches. The operator picks them (a group, a
 * team, single systems, environments); Save stays blocked until they do.
 */
const WATCHED_SYSTEMS = { groups: ["REPLACE_GROUP"] };

/** Maintenance outcome (owned by the maintenance plugin). */
const MAINTENANCE_STARTS = "maintenance.maintenance_starts";

/**
 * Not while this run's system is in a maintenance window. "This run's
 * system" is the system the outcome trigger fired for, so a window on one
 * system of the watched group never hides an outage on another one. A run
 * with no system cannot happen with an outcome trigger; should it, the
 * outcome counts as not holding and the negation passes.
 */
const NOT_IN_MAINTENANCE = {
  not: {
    outcome: {
      id: MAINTENANCE_STARTS,
      target: { subject: true as const },
      ifNoSubject: "fail" as const,
    },
  },
};

export const openIncidentOnSustainedOutage = defineAutomationTemplate({
  id: "open-incident-on-sustained-outage",
  label: "Open an incident when a system stays down",
  description:
    "Opens an incident when a system you pick has been unhealthy or degraded for 10 minutes and resolves it once the system has been healthy for 10 minutes. Several failing checks share one incident, and systems in maintenance are skipped.",
  category: "Incident response",
  icon: "CircleExclamationPoint",
  definition: {
    name: "Open an incident when a system stays down",
    description:
      "Opens one incident per system after 10 minutes of being unhealthy or degraded and resolves it after 10 healthy minutes.",
    triggers: [
      {
        id: "down",
        event: SYSTEM_BECOMES_UNHEALTHY,
        target: WATCHED_SYSTEMS,
        behavior: "each",
        // Degraded counts too, as with the former "system degraded" event.
        config: { includeDegraded: true },
        // The dwell re-confirms the outcome after 10 minutes: a recovery in
        // between cancels the run, so blips never open an incident.
        for: { minutes: 10 },
      },
    ],
    conditions: [NOT_IN_MAINTENANCE],
    // One in-flight run per system, so a flapping system never stacks runs.
    mode: "single",
    concurrency_scope: "context_key",
    actions: [
      {
        id: "open_incident",
        action: INCIDENT_CREATE,
        config: {
          title: "{{ trigger.payload.systemName | default(trigger.payload.systemId) }} is down",
          description:
            "Opened automatically: the system has been {{ trigger.payload.newStatus }} for 10 minutes.",
          severity: "major",
          systemIds: ["{{ trigger.payload.systemId }}"],
          initialMessage:
            "{{ trigger.payload.healthyChecks }} of {{ trigger.payload.totalChecks }} health checks are healthy. We are investigating.",
          // Reuse the system's open incident instead of opening a duplicate.
          dedupe_open_for_system: true,
        },
      },
      {
        id: "await_recovery",
        wait_until: {
          condition: {
            and: [
              "health.system.status == 'healthy'",
              "health.system.in_status_since | older_than(10 | minutes)",
            ],
          },
        },
      },
      {
        id: "resolve_incident",
        // Resolves the incident `open_incident` opened (its artifact).
        action: INCIDENT_RESOLVE,
        config: {
          message: "The system has been healthy for 10 minutes. Resolved automatically.",
        },
      },
    ],
  },
});

export const openIncidentOnFlapping = defineAutomationTemplate({
  id: "open-incident-on-flapping",
  label: "Open an incident when a system keeps failing",
  description:
    "Opens an incident when a system you pick turns unhealthy or degraded 3 times within an hour, so an unstable system gets attention even when each outage is short. Opens at most one per system while this goes on.",
  category: "Incident response",
  icon: "Activity",
  definition: {
    name: "Open an incident when a system keeps failing",
    description:
      "Counts the times each system stops being healthy and opens one incident when it happens 3 times within 60 minutes.",
    triggers: [
      {
        id: "flapping",
        event: SYSTEM_BECOMES_UNHEALTHY,
        target: WATCHED_SYSTEMS,
        behavior: "each",
        // Every healthy -> not healthy edge counts; a degraded <-> unhealthy
        // step while already down does not.
        config: { includeDegraded: true },
        // Fire on the crossing edge only; re-armed as the window drains.
        window: { count: 3, minutes: 60, refire: "once" },
      },
    ],
    conditions: [NOT_IN_MAINTENANCE],
    // One in-flight run per system; the incident itself is reused below.
    mode: "single",
    concurrency_scope: "context_key",
    actions: [
      {
        id: "open_incident",
        action: INCIDENT_CREATE,
        config: {
          title: "{{ trigger.payload.systemName | default(trigger.payload.systemId) }} keeps failing",
          description:
            "Opened automatically: the system stopped being healthy 3 times within an hour.",
          severity: "minor",
          systemIds: ["{{ trigger.payload.systemId }}"],
          initialMessage:
            "The system keeps switching between healthy and unhealthy. Short outages each recover on their own, so check the system's health history for the pattern.",
          // One open incident per system: a system that keeps flapping, or
          // already has an open incident, does not get a second one.
          dedupe_open_for_system: true,
        },
      },
    ],
  },
});

/**
 * AI-summarize a newly created incident into a one-line headline plus a
 * recommended first step, then notify a responder. Needs an AI connection.
 */
export const aiSummarizeNewIncident = defineAutomationTemplate({
  id: "ai-summarize-new-incident",
  // Shipped by automation-backend before it moved to its owning plugin.
  legacyIds: ["automation.ai-summarize-new-incident"],
  label: "AI summarize new incident and notify responder",
  description:
    "When an incident is created, use AI to write a short, plain-language summary from the incident details, then notify a responder with that summary and a recommended first step.",
  category: "Incident response",
  icon: "FileText",
  definition: {
    name: "AI summarize new incident and notify responder",
    description: "Summarizes a newly created incident with AI and notifies a responder.",
    triggers: [{ event: INCIDENT_CREATED }],
    conditions: [],
    actions: [
      {
        id: "summarize",
        action: automationPrimitiveIds.aiAnalyze,
        config: {
          connectionId: "REPLACE_AI_CONNECTION",
          // The trigger payload carries the incident's id, severity and
          // status; the agent reads the title and description itself.
          prompt:
            "An incident was just created (id {{ trigger.payload.incidentId }}, severity {{ trigger.payload.severity }}, status {{ trigger.payload.status }}). Look up the incident's title, description and affected systems with your incident tools. Then write a concise, responder-friendly summary in plain language so an on-call engineer can grasp it at a glance. Avoid jargon, keep it factual, and base your output only on what you found.",
          outputFields: [
            {
              key: "summary_line",
              type: "string",
              description:
                "A single-line, plain-language headline summarizing the incident for a responder.",
            },
            {
              key: "recommended_first_step",
              type: "string",
              description:
                "One concrete, actionable first step the responder should take to begin triage.",
            },
          ],
        },
      },
      {
        id: "notify",
        action: automationPrimitiveIds.notifyUser,
        config: {
          userId: "REPLACE_USER",
          title: "New {{ trigger.payload.severity }} incident",
          body: "{{ artifacts.summarize.analysis.data.summary_line }}\n\nRecommended first step: {{ artifacts.summarize.analysis.data.recommended_first_step }}",
          importance: "warning",
        },
      },
    ],
  },
});

/** Every template this plugin contributes, in gallery order. */
export const incidentAutomationTemplates: AutomationTemplateInput[] = [
  openIncidentOnSustainedOutage,
  openIncidentOnFlapping,
  aiSummarizeNewIncident,
];
