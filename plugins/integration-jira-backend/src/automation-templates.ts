/**
 * Automation templates the Jira integration contributes to the editor's
 * template gallery. Their purpose is a Jira ticket, so they live here even
 * though they react to the health-check plugin's outcomes: those ids are named
 * as strings (this plugin does not depend on the health-check plugin), the
 * automation backend withholds a template at boot on an instance without
 * them, `scripts/automation-templates.test.ts` validates them against the
 * real outcomes and `scripts/automation-template-scenarios.test.ts` runs
 * them. Each needs a Jira connection; the AI triage one also needs
 * an AI connection (both derived and shown as "Needs" in the gallery).
 */
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "@checkstack/integration-jira-common";
import { mirrorJiraIssuesAsIncidents } from "./lifecycle/template";

const jira = (id: string) => qualifiedCapabilityId({ pluginMetadata, id });

const CREATE_ISSUE = jira("create_issue");
const SEARCH_ISSUES = jira("search_issues");
const ADD_COMMENT = jira("add_comment");
const TRANSITION_ISSUE = jira("transition_issue");

/** Health-check outcomes (owned by the health-check plugin). */
const SYSTEM_BECOMES_UNHEALTHY = "healthcheck.system_becomes_unhealthy";
const SYSTEM_RECOVERS = "healthcheck.system_recovers";

/**
 * The systems both templates watch, picked by the operator (a group, a team,
 * single systems). Pick the same systems in both so every ticket filed is
 * also closed.
 */
const WATCHED_SYSTEMS = { groups: ["REPLACE_GROUP"] };

/**
 * The stable per-system label both templates correlate a ticket by.
 * `systemId` is always on the trigger payload (unlike the optional
 * `systemName`), so the label never renders empty.
 */
const SYSTEM_LABEL = "checkstack-sys-{{ trigger.payload.systemId }}";

/**
 * Every ticket that is not closed. A new one usually starts in "To do", so
 * looking only for tickets in progress would miss the one just filed.
 */
const OPEN_TICKETS = "statusCategory != Done";

/**
 * AI-triage a newly-degraded system, then file a Jira bug only if no open
 * ticket already exists for that system (dedup via search).
 */
export const aiTriageFileJiraBug = defineAutomationTemplate({
  id: "ai-triage-file-jira-bug",
  // Shipped by automation-backend before it moved to its owning plugin.
  legacyIds: ["automation.ai-triage-file-jira-bug"],
  label: "AI triage and file Jira bug",
  description:
    "When a system you pick is degraded or down, use AI to draft a Jira bug from what happened, search Jira for an existing open ticket for that system, and create a new Bug only if none is found. Systems in maintenance are skipped.",
  category: "Incident response",
  icon: "Ticket",
  definition: {
    name: "AI triage and file Jira bug",
    description:
      "AI triages a failing system and files a Jira bug if no open ticket already exists.",
    triggers: [
      {
        event: SYSTEM_BECOMES_UNHEALTHY,
        target: WATCHED_SYSTEMS,
        behavior: "each",
        // Degraded counts too, as with the former "system degraded" event.
        config: { includeDegraded: true },
      },
    ],
    // Per system (the run is about the system that changed): planned work
    // never files a bug.
    conditions: ["!health.system.in_maintenance"],
    actions: [
      {
        id: "triage",
        action: automationPrimitiveIds.aiAnalyze,
        config: {
          connectionId: "REPLACE_AI_CONNECTION",
          prompt:
            "A monitored system has become degraded. Draft a concise Jira bug report for the on-call engineer.\n\nSystem name: {{ trigger.payload.systemName | default(trigger.payload.systemId) }}\nSystem ID: {{ trigger.payload.systemId }}\nNew status: {{ trigger.payload.newStatus }}\nPrevious status: {{ trigger.payload.previousStatus }}\nHealthy checks: {{ trigger.payload.healthyChecks }} of {{ trigger.payload.totalChecks }}\nDetected at: {{ trigger.payload.timestamp }}\n\nWrite a short, specific bug title that names the affected system and the symptom. Write a clear description summarizing what changed, the impacted check counts, and suggested first investigation steps. Keep it factual and actionable.",
          outputFields: [
            {
              key: "title",
              type: "string",
              description:
                "Concise Jira bug title naming the degraded system and its symptom.",
            },
            {
              key: "description",
              type: "string",
              description:
                "Clear bug description summarizing the degradation, impacted check counts, and suggested first investigation steps.",
            },
          ],
        },
      },
      {
        id: "find_existing",
        action: SEARCH_ISSUES,
        config: {
          connectionId: "REPLACE_JIRA_CONNECTION",
          projectKey: "REPLACE_PROJECT",
          jql: OPEN_TICKETS,
          // `file_bug` below tags the issue with the same label on create.
          labels: SYSTEM_LABEL,
        },
      },
      {
        choose: [
          {
            // File the bug only when no open ticket exists for this system.
            when: "artifacts.find_existing.issue_search.found != true",
            sequence: [
              {
                id: "file_bug",
                action: CREATE_ISSUE,
                config: {
                  connectionId: "REPLACE_JIRA_CONNECTION",
                  projectKey: "REPLACE_PROJECT",
                  issueTypeId: "REPLACE_ISSUE_TYPE",
                  summary: "{{ artifacts.triage.analysis.data.title }}",
                  description: "{{ artifacts.triage.analysis.data.description }}",
                  // Tag with the per-system label so the recovery template
                  // (and future runs) find this exact ticket.
                  fieldMappings: [{ fieldKey: "labels", value: SYSTEM_LABEL }],
                },
              },
            ],
          },
        ],
      },
    ],
  },
});

/**
 * When a system recovers, find its open Jira ticket, post a recovery comment,
 * and apply a workflow transition (e.g. to Done).
 */
export const jiraCommentTransitionOnRecovery = defineAutomationTemplate({
  id: "jira-comment-transition-on-recovery",
  // Shipped by automation-backend before it moved to its owning plugin.
  legacyIds: ["automation.jira-comment-transition-on-recovery"],
  label: "Close Jira ticket on recovery",
  description:
    "When a system you pick is up again, find its open Jira ticket, post a recovery comment, and transition the ticket to a resolved workflow state.",
  category: "Incident response",
  icon: "CircleCheck",
  definition: {
    name: "Close Jira ticket on recovery",
    description:
      "On healthcheck recovery, locate the matching open Jira issue, comment that the system recovered, and apply a workflow transition.",
    triggers: [{ event: SYSTEM_RECOVERS, target: WATCHED_SYSTEMS, behavior: "each" }],
    conditions: [],
    actions: [
      {
        id: "find_ticket",
        action: SEARCH_ISSUES,
        config: {
          connectionId: "REPLACE_JIRA_CONNECTION",
          projectKey: "REPLACE_PROJECT",
          jql: OPEN_TICKETS,
          // The label the "AI triage and file Jira bug" template tags with.
          labels: SYSTEM_LABEL,
        },
      },
      {
        id: "close_if_found",
        choose: [
          {
            when: "artifacts.find_ticket.issue_search.found == true",
            sequence: [
              {
                id: "post_comment",
                action: ADD_COMMENT,
                config: {
                  connectionId: "REPLACE_JIRA_CONNECTION",
                  issueKey: "{{ artifacts.find_ticket.issue_search.firstIssueKey }}",
                  body: "System {{ trigger.payload.systemName | default(trigger.payload.systemId) }} has recovered and is up again. Closing this ticket automatically.",
                },
              },
              {
                id: "transition",
                action: TRANSITION_ISSUE,
                config: {
                  connectionId: "REPLACE_JIRA_CONNECTION",
                  issueKey: "{{ artifacts.find_ticket.issue_search.firstIssueKey }}",
                  transitionId: "REPLACE_TRANSITION",
                },
              },
            ],
          },
        ],
      },
    ],
  },
});

/** Every template this plugin contributes, in gallery order. */
export const jiraAutomationTemplates: AutomationTemplateInput[] = [
  mirrorJiraIssuesAsIncidents,
  aiTriageFileJiraBug,
  jiraCommentTransitionOnRecovery,
];
