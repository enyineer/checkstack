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
 * Every run first looks up "the open incident for THIS issue" with a
 * `find_artifact` step (`mirrored`): the incident artifact the `opened` run
 * recorded is keyed by the run's context key (the issue, as every Jira
 * trigger scopes runs to it), which the payload carries as `contextKey`. The
 * incident artifact closes on its own when the incident is resolved, so an
 * update to an issue whose incident someone already resolved posts nothing.
 * The `&& artifacts.mirrored...` guards make update / close a no-op for an
 * issue that never got an incident (e.g. it already matched before the
 * automation existed).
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

/** "The open incident an earlier run created for THIS issue" (found below). */
const HAS_INCIDENT = "artifacts.mirrored.incident.incidentId";

export const mirrorJiraIssuesAsIncidents: AutomationTemplateInput = {
  id: "mirror-jira-issues-as-incidents",
  label: "Mirror Jira issues as incidents",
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
        // The open incident the `opened` run created for this issue, if any.
        id: "mirrored",
        find_artifact: {
          type: "incident.incident",
          key: "{{ trigger.payload.contextKey }}",
          state: "open",
        },
      },
      {
        choose: [
          {
            when: "trigger.payload.lifecycle == 'opened'",
            sequence: [
              {
                // Recorded under this issue's key, so later runs find it
                // with the `mirrored` step above.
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
