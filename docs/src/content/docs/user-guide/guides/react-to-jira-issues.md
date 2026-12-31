---
title: "React to Jira issues"
description: "Trigger automations when Jira issues are created, change, gain or lose a label, close, or are deleted, and mirror each issue as an incident."
---

The Jira integration can do more than file tickets: it can also watch a Jira project and start automations when issues there change. You pick a project and, optionally, components and labels (German Jira UI: "Stichwörter"). Checkstack then fires a trigger when a matching issue is created, changes, starts or stops matching, changes status, or is deleted. That is enough to keep a Checkstack incident in lock-step with a Jira ticket: open the incident when a ticket gets the `checkstack` label, post the ticket's changes as incident updates, and resolve the incident when the ticket is closed, deleted, or loses the label.

## Before you start

- A Jira connection under **Settings > Organization > Integrations** (Jira Cloud or Data Center). The connection's account needs **Browse projects** permission on every project you want to watch.
- An automation service account (`runAs`) with the permission to search Jira issues (every Jira trigger needs it, `integration-jira.search_issues.read`), read access to the systems involved, and the permissions for the actions you run, for example creating, updating and resolving incidents.

## Quick start: the "Mirror Jira issues as incidents" template

1. Open **Automations**, click **New automation**, and pick **Mirror Jira issues as incidents** from the template gallery.
2. Open the single **Jira issue lifecycle** trigger and choose your Jira connection and project. Adjust the label (`checkstack` by default) and, optionally, pick components. You set the filter once; the whole lifecycle uses it.
3. On **Create incident**, pick the affected systems and the severity.
4. Choose the service account and save.

From then on, each matching Jira issue gets exactly one incident:

| In Jira | In Checkstack |
|---------|---------------|
| An issue is created with the label, or the label is added later | An incident opens, titled `OPS-42: <summary>`. |
| A tracked field of that issue changes (status, summary, labels, ...) | An update is posted to **that** incident. |
| The issue is closed, deleted, moved to another project, or loses the label | **That** incident is resolved. |
| The issue is reopened, or gets the label again | A new incident opens. |

## What happens, step by step

Here is one ticket's life with the template running (project `OPS`, label `checkstack`, **Exclude done issues** on):

1. Someone creates **OPS-42** "Checkout returns 502" with the label `checkstack`. Within a minute, Checkstack sees the new issue. The **Jira issue lifecycle** trigger fires with `trigger.payload.lifecycle` = `opened`. The run takes the `opened` branch, and the step `open_incident` creates the incident "OPS-42: Checkout returns 502".
2. Someone moves OPS-42 to **In progress** and edits the summary. The next poll sees the change. The trigger fires with `lifecycle` = `updated`, and `trigger.payload.changes.fields` lists `status, summary`. Its first step `mirrored` finds the open incident step 1 created for OPS-42, so `artifacts.mirrored.incident.incidentId` is that incident and the `updated` branch posts the update to it.
3. Someone adds a comment. Comments are not a tracked field, so nothing happens.
4. Someone closes OPS-42. With **Exclude done issues**, a closed issue no longer matches, so the trigger fires with `lifecycle` = `closed`. The run resolves the incident from step 1.

Each run is listed under the automation's **Runs**, with the trigger payload (including `lifecycle` and `changes`) and every step's result.

## How Checkstack sees Jira changes

Checkstack **polls** Jira. Nothing has to be configured on the Jira side, and it works when Jira cannot reach your Checkstack instance (for example Jira Cloud and an internal Checkstack).

- Once a minute, Checkstack asks Jira for the issues updated since the last poll in every project that an **enabled** automation watches. Projects nothing watches are not polled.
- It compares each issue with the state it saw last time to work out what changed, so a trigger fires at most about a minute after the change in Jira.
- Deleted issues never appear in a search. Every 10 minutes Checkstack re-checks the issues it knows by id, so a deletion fires within about 10 minutes.
- The first time a project is watched, Checkstack silently records the issues updated in the last 90 days (the 2,000 most recently updated ones). Nothing fires for these existing issues; only changes from then on do.
- Changes to fields Checkstack does not track, such as a new comment, never fire a trigger. The tracked fields are labels, components, status, summary, priority, assignee, issue type and project.

## The triggers

All triggers (named **Jira issue created**, **Jira issue lifecycle** and so on) live in the **Jira** category of the trigger picker and share the same filter:

| Field | Meaning |
|-------|---------|
| Jira connection | The connection to watch through. |
| Project | The project to watch. |
| Components | Optional. The issue must have at least one of these components. |
| Labels | Optional. The issue must carry these labels ("Stichwörter"). Matching ignores case. |
| Label match | With several labels: `any` (default) or `all` of them. |
| Exclude done issues | Optional. Treat issues in a Done status as not matching, so closing an issue counts as it stopping to match. |

| Trigger | Fires when |
|---------|-----------|
| `integration-jira.issue_lifecycle` | **One trigger for the whole lifecycle.** Fires whenever one of the next three would, and tells the run which through `trigger.payload.lifecycle`: `opened` (started matching), `updated` (changed while matching) or `closed` (stopped matching). Configure the filter once and branch on the phase. |
| `integration-jira.issue_created` | A new issue is created that matches the filter. |
| `integration-jira.issue_matched` | An issue **starts** matching: it was created matching, a label or component was added, or (with **Exclude done issues**) it was reopened. |
| `integration-jira.issue_updated` | A tracked field changes on an issue that matched before **and** still matches. Optionally only for one field (for example `status`). |
| `integration-jira.issue_unmatched` | An issue **stops** matching: a label or component was removed, it was closed (with **Exclude done issues**), it moved to another project, or it was deleted. |
| `integration-jira.issue_status_changed` | A matching issue moves to another status. Optionally only into a status category (`new`, `indeterminate`, `done`) or an exact status name. |
| `integration-jira.issue_deleted` | A matching issue was deleted. |

> [!TIP]
> **Jira issue started matching**, **Jira issue updated** and **Jira issue stopped matching** never fire for the same change. The edit that adds the label opens the incident; it does not also post an "updated" message. **Jira issue lifecycle** combines the three into one trigger, which is the easiest way to model an issue's lifecycle.

## Find the incident an earlier run created

Every Jira trigger runs in the context of its issue (`<connectionId>:<issueKey>`), and the incident artifact the `opened` run records is keyed by it. Each later run starts with a **Find a result** step that looks up the open incident for THIS issue:

```yaml
- id: mirrored
  find_artifact:
    type: incident.incident
    key: "{{ trigger.payload.contextKey }}"
    state: open
```

The incident is then `artifacts.mirrored.incident.incidentId`. You don't search Jira or store the id anywhere, and issues never see each other's incidents. Because an incident artifact closes when the incident is resolved, an issue whose incident someone already resolved in Checkstack gets no further updates. See [Continue work across runs](/checkstack/user-guide/concepts/automations/#continue-work-across-runs).

The editor helps at every point:

- The find step's card shows where its match lives, for example `{{ artifacts.mirrored.incident }}`.
- Type a field name such as `incidentId` in any field or condition and the autocomplete offers `artifacts.mirrored.incident.incidentId`, marked *Found by step "mirrored"*.
- **Explain run** shows what the find searched and which incident it matched.

Any step can use the reference: post a Jira comment linking the incident, notify someone, or branch on whether the issue has an open incident:

```yaml partial
- choose:
    - when: "trigger.payload.lifecycle == 'updated' && artifacts.mirrored.incident.incidentId"
      sequence:
        - id: post_update
          action: incident.add_update
          config:
            incidentId: "{{ artifacts.mirrored.incident.incidentId }}"
            message: "Jira {{ trigger.payload.issueKey }} changed ({{ trigger.payload.changes.fields | join(', ') }})."
```

> [!IMPORTANT]
> Guard with `&& artifacts.<id>...` (truthiness), not `!= null`. A find that matched nothing leaves the reference empty, which evaluates to `undefined`, and `undefined != null` is `true` in automation expressions.

The guard also covers issues that already matched before the automation existed: they have no incident, so their updates and closing are skipped instead of failing.

> [!NOTE]
> Automations written before **Find a result** existed reference `artifacts.open_incident.incident.incidentId` directly: a run still starts with what each step produced for the same issue in an earlier run. That keeps working; the find is clearer and skips incidents that are already resolved.

## The full automation

This is what the template creates (with your connection, project and system filled in):

```yaml
name: Mirror Jira issues as incidents
mode: queued
concurrency_scope: context_key
triggers:
  - id: jira
    event: integration-jira.issue_lifecycle
    config: { connectionId: <jira-connection-id>, projectKey: OPS, labels: [{ label: checkstack }], labelMatch: any, excludeDone: true }
actions:
  - id: mirrored
    find_artifact:
      type: incident.incident
      key: "{{ trigger.payload.contextKey }}"
      state: open
  - choose:
      - when: "trigger.payload.lifecycle == 'opened'"
        sequence:
          - id: open_incident
            action: incident.create
            config:
              title: "{{ trigger.payload.issueKey }}: {{ trigger.payload.summary }}"
              description: "Mirrors Jira issue {{ trigger.payload.issueUrl }}"
              severity: major
              systemIds: [<system-id>]
              initialMessage: "Opened from Jira issue {{ trigger.payload.issueKey }} ({{ trigger.payload.status }})."
      - when: "trigger.payload.lifecycle == 'updated' && artifacts.mirrored.incident.incidentId"
        sequence:
          - id: post_update
            action: incident.add_update
            config:
              incidentId: "{{ artifacts.mirrored.incident.incidentId }}"
              message: "Jira {{ trigger.payload.issueKey }} changed ({{ trigger.payload.changes.fields | join(', ') }}). Status: {{ trigger.payload.status }}."
      - when: "trigger.payload.lifecycle == 'closed' && artifacts.mirrored.incident.incidentId"
        sequence:
          - id: resolve
            action: incident.resolve
            config:
              incidentId: "{{ artifacts.mirrored.incident.incidentId }}"
              message: "Jira issue {{ trigger.payload.issueKey }} was closed, deleted, or no longer matches."
```

`concurrency_scope: context_key` applies the mode per issue, and `queued` makes sure a change is not dropped while an earlier run for the same issue is still running.

## What the event contains

Use these fields in templates (`{{ trigger.payload.issueKey }}`) and conditions (`trigger.payload.changes.labelsAdded`):

| Field | Description |
|-------|-------------|
| `event` | `created`, `updated` or `deleted`. |
| `lifecycle` | Only on **Jira issue lifecycle**: `opened`, `updated` or `closed` for this automation's filter. |
| `issueKey`, `issueUrl`, `projectKey`, `summary`, `status` | The issue at a glance. |
| `issue` | The full current state: `labels`, `components`, `status`, `statusCategory`, `issueType`, `priority`, `assignee`, `createdAt`, `updatedAt`. For a deleted issue, its last known state. |
| `previous` | The same shape as of the previous poll, or `null` for a new issue. |
| `changes` | `labelsAdded`, `labelsRemoved`, `componentsAdded`, `componentsRemoved`, `statusChanged`, `statusCategoryChanged`, `summaryChanged`, and `fields` (names of the changed fields). |
| `connectionId`, `contextKey` | The connection and the per-issue key runs are scoped to. When an issue stops matching because it moved to another project, `contextKey` still names the key it had before the move, while `issueKey` is the new one. |

## Limits to know about

- **Latency** is up to about one minute for changes and about 10 minutes for deletions.
- **Lost access looks like a deletion**: if the connection's account can no longer see an issue (permissions changed), Checkstack reports it as deleted. Jira does not distinguish the two.
- **Old issues**: an issue last updated more than 90 days before the project was first watched, or not among the 2,000 most recently updated ones then, is recorded silently on its next change. Only the change after that is compared, so that first change does not fire a trigger.
- **Long gaps**: if a project was not polled for more than 24 hours (all its automations were disabled, or Checkstack was down), Checkstack re-records the project silently instead of replaying the changes in between. Deletions from that gap are still reported by the next deletion check.
- **Delivery** is at-least-once. In rare failure cases (a crash between firing and recording) the same change can fire twice, so design actions to tolerate a repeat.

## Where to go next

- [Automations](/checkstack/user-guide/concepts/automations/) for modes, conditions and the run log.
- [Integrations](/checkstack/user-guide/concepts/integrations/) for connections and the Jira actions (create, transition, comment, search).
