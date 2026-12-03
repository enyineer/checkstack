/**
 * "Mirror Jira issues as incidents" - a ready-to-use automation template.
 *
 * One automation, ONE trigger (`issue_lifecycle`, so the Jira filter is
 * configured once), one incident per Jira issue:
 *
 *   - lifecycle == opened  -> create the incident (step id `open_incident`)
 *   - lifecycle == updated -> post an update to THAT incident
 *   - lifecycle == closed  -> resolve THAT incident (label removed, issue
 *                             closed, moved away, or deleted)
 *
 * The later runs reference the incident the `opened` run created as
 * `artifacts.open_incident.incident.incidentId`: every Jira trigger scopes runs to
 * the issue (context key), and the engine seeds `artifacts.<actionId>` with
 * what an earlier run produced for the same issue. The `&& artifacts...`
 * guards make update / close a no-op for an issue that never got an incident
 * (e.g. it already matched before the automation existed).
 *
 * The incident actions belong to the incident plugin; the template references
 * them by id only (no package dependency). The startup validator skips the
 * template on an instance without them.
 */
import type { AutomationTemplateInput } from "@checkstack/automation-common";
import { pluginMetadata } from "@checkstack/integration-jira-common";
import { JIRA_ISSUE_TRIGGER_IDS } from "./triggers";

const event = (id: string) => `${pluginMetadata.pluginId}.${id}`;

const filter = {
  connectionId: "REPLACE_JIRA_CONNECTION",
  projectKey: "REPLACE_PROJECT",
  labels: [{ label: "checkstack" }],
  labelMatch: "any",
  excludeDone: true,
};

/** "The incident step `open_incident` created for THIS issue". */
const HAS_INCIDENT = "artifacts.open_incident.incident.incidentId";

export const mirrorJiraIssuesAsIncidents: AutomationTemplateInput = {
  id: "mirror-jira-issues-as-incidents",
  name: "Mirror Jira issues as incidents",
  description:
    "Open an incident when a Jira issue gets a label (or is created with it), post its changes as incident updates, and resolve the incident when the issue is closed, deleted, or loses the label.",
  category: "Incident response",
  icon: "Ticket",
  definition: {
    name: "Mirror Jira issues as incidents",
    description:
      "One incident per matching Jira issue, kept in sync with the issue's lifecycle.",
    mode: "queued",
    // Serialize runs PER ISSUE (open before update before close) while
    // different issues run independently.
    concurrency_scope: "context_key",
    triggers: [{ id: "jira", event: event(JIRA_ISSUE_TRIGGER_IDS.lifecycle), config: filter }],
    conditions: [],
    actions: [
      {
        choose: [
          {
            when: "trigger.payload.lifecycle == 'opened'",
            sequence: [
              {
                // The id other runs use to reference this incident:
                // artifacts.open_incident.incident.incidentId
                id: "open_incident",
                action: "incident.create",
                config: {
                  title: "{{ trigger.payload.issueKey }}: {{ trigger.payload.summary }}",
                  description: "Mirrors Jira issue {{ trigger.payload.issueUrl }}",
                  severity: "major",
                  systemIds: ["REPLACE_SYSTEM"],
                  initialMessage:
                    "Opened from Jira issue {{ trigger.payload.issueKey }} ({{ trigger.payload.status }}).",
                },
              },
            ],
          },
          {
            when: `trigger.payload.lifecycle == 'updated' && ${HAS_INCIDENT}`,
            sequence: [
              {
                id: "post_update",
                action: "incident.add_update",
                config: {
                  incidentId: `{{ ${HAS_INCIDENT} }}`,
                  message:
                    "Jira {{ trigger.payload.issueKey }} changed ({{ trigger.payload.changes.fields | join(', ') }}). Status: {{ trigger.payload.status }}.",
                },
              },
            ],
          },
          {
            when: `trigger.payload.lifecycle == 'closed' && ${HAS_INCIDENT}`,
            sequence: [
              {
                id: "resolve",
                action: "incident.resolve",
                config: {
                  incidentId: `{{ ${HAS_INCIDENT} }}`,
                  message:
                    "Jira issue {{ trigger.payload.issueKey }} was closed, deleted, or no longer matches.",
                },
              },
            ],
          },
        ],
      },
    ],
  },
};
