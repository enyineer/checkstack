---
title: "Build your first automation"
description: "Click by click: open an incident when a system stays degraded, and resolve that same incident when it recovers."
---

In this walkthrough you build a complete automation in the visual editor: when a system has been degraded for 10 minutes, Checkstack opens an incident; when the system is healthy again, it resolves that same incident. Along the way you use the pieces every automation is made of: triggers, a branch, a step that produces an artifact, and a later run that references it. For the concepts behind each step, see [Automations](/checkstack/user-guide/concepts/automations/).

## Before you start

- At least one system with a health check. See [Set up your first health check](/checkstack/user-guide/guides/first-health-check/).
- A service account allowed to create and resolve incidents. See [API keys and service accounts](/checkstack/user-guide/reference/api-keys/).

## 1. Create the automation

1. Open **Automations** and click **New automation**.
2. Click **Start blank**.
3. Under **General**, set **Name** to `Incident for sustained degradation`.
4. Under **Run as (service account)**, pick your service account.
5. Set **Concurrency mode** to `queued`, so a recovery is never dropped while another run for the automation is still going.

## 2. Add the "degraded" trigger

1. Under **Triggers**, click **Add trigger**, search for `degraded`, and pick **System health degraded**.
2. Click the new trigger card to open its panel.
3. Set **ID** to `degraded`. The steps use this ID to tell the two triggers apart.
4. Turn on **Dwell: fire only if the matched state still holds after** and set it to `10` `minutes`. A short blip that recovers within 10 minutes now never opens an incident.
5. Optional: under **Filter**, click **Add condition** to limit the trigger to one system, for example `systemName` *equals* `Payments API`.

## 3. Add the "recovered" trigger

1. Click **Add trigger** again, search for `restored`, and pick **System health restored** (event `healthcheck.system_healthy`).
2. Open it and set **ID** to `recovered`.

Both cards now show their ID first, for example **id: degraded · healthcheck.system_degraded · with dwell**.

## 4. Branch on which trigger fired

1. Under **Actions**, click **Add step**, switch to **Building blocks**, and pick **Choose (if / else)**.
2. Open the **Choose** card. In **When (branch 1)**, type the expression `trigger.id == 'degraded'`. Start typing `trigger.id` and the editor suggests it. The values it lists (`"degraded" | "recovered"`) are your trigger IDs.
3. Click **Add branch** and enter `trigger.id == 'recovered' && artifacts.open_incident.incident.incidentId`. You add the step it refers to in the next section. The second half means "only if an incident was opened for this system".

> [!NOTE]
> Branch conditions are **expressions**: no `{{ }}`. You only use `{{ }}` inside step settings such as a title or a message.

## 5. Open the incident

1. In branch 1, click **Add step**, and on the **Actions** tab pick **Create incident**.
2. Fill in:
   - **Title**: `{{ trigger.payload.systemName }} is degraded`. Inside `{{ }}`, start typing `systemName` and pick the suggestion.
   - **Severity**: `major`.
   - **Affected systems**: click **Add affected system**. The row is a system picker. Click **Use a template** on it and enter `{{ trigger.payload.systemId }}`, so the incident is attached to whichever system degraded. (To always use one fixed system, pick it from the list instead.)
3. Open **Advanced** and set the step's **Id** to `open_incident`.

The card now reads **Create incident · create → artifacts.open_incident**. That is where the incident this step creates can be read from, in this run and in later runs for the same system.

## 6. Resolve the same incident

1. In branch 2, click **Add step** and pick **Resolve incident**.
2. The **Incident** field is a picker of open incidents. Click **Use a template**, type `{{ incidentId` and pick `artifacts.open_incident.incident.incidentId`. Below the suggestion the editor explains where it comes from: *From step "Create incident" in an earlier run for the same system*.
3. Set **Message** to `{{ trigger.payload.systemName }} recovered.`

Why this works: the run for "recovered" is a different run from the one that opened the incident. Both runs are about the same system (their **context**), so the second run starts with the first run's `open_incident` artifact already available. A recovery of a *different* system never sees it.

## 7. Save and check the YAML

Click **Save**. Switch to the **YAML** tab to see the same automation as text:

```yaml
name: Incident for sustained degradation
mode: queued
concurrency_scope: context_key
triggers:
  - id: degraded
    event: healthcheck.system_degraded
    for: { minutes: 10 }
  - id: recovered
    event: healthcheck.system_healthy
actions:
  - choose:
      - when: "trigger.id == 'degraded'"
        sequence:
          - id: open_incident
            action: incident.create
            config:
              title: "{{ trigger.payload.systemName }} is degraded"
              severity: major
              systemIds: ["{{ trigger.payload.systemId }}"]
      - when: "trigger.id == 'recovered' && artifacts.open_incident.incident.incidentId"
        sequence:
          - id: resolve_incident
            action: incident.resolve
            config:
              incidentId: "{{ artifacts.open_incident.incident.incidentId }}"
              message: "{{ trigger.payload.systemName }} recovered."
```

> [!TIP]
> To run the mode per system rather than for the whole automation, add `concurrency_scope: context_key` in the YAML tab, as above. Then many systems can be degraded at once without their runs waiting for each other.

## 8. Watch it work

When a system degrades for more than 10 minutes:

1. An incident titled `<system> is degraded` appears under **Incidents**.
2. The **Automations** list shows the automation's **Last run** (status and time), so a failing automation stands out.
3. On the automation, click **Runs**. Each run is labelled with its trigger and what it was about, for example *System health degraded · Payments API*. A run's page shows the trigger payload, each step by name and position (*Create incident · Step 1 › branch 1 › step 1*), and the incident artifact it produced.

When the system recovers, a second run appears and the incident is resolved with your message.

To try it without waiting for a real outage, click **Run now**, choose the **degraded** trigger and edit the event payload (for example set `systemId` and `systemName`). After the first real run, the payload is pre-filled from it.

If a run failed, open it. The failed step shows its error inline. The most common one is a missing permission: grant the access rule it names to the service account's role.

## Where to go next

- [Automations](/checkstack/user-guide/concepts/automations/) explains triggers, templates, artifacts and context in depth.
- [Build auto-incident automations](/checkstack/user-guide/guides/customise-auto-incident/) adds maintenance checks, cooldowns and flapping detection.
- [React to Jira issues](/checkstack/user-guide/guides/react-to-jira-issues/) applies the same pattern to Jira tickets, from a ready-made template.
