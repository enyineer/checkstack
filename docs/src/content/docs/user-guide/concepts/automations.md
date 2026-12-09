---
title: Automations
description: How automations work - triggers, the data a run sees, how steps reference each other, and how to build, test, and debug one - with worked examples.
---

An automation wires a trigger to an ordered set of actions, so Checkstack does not just tell you something happened, it reacts. "When a system stays degraded for ten minutes, open an incident, and resolve it when the system recovers" is one automation. "Mirror every Jira ticket labelled `checkstack` as an incident" is another. This page explains how automations work, using examples throughout. To build one click by click, follow [Build your first automation](/checkstack/user-guide/guides/build-your-first-automation/).

## A first example

This automation opens an incident when a system has been degraded for 10 minutes, and resolves that same incident when the system is healthy again:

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

What happens:

1. The **Payments API** system becomes degraded. The `degraded` trigger matches, and because of `for: { minutes: 10 }` it waits 10 minutes, then checks the system is *still* degraded. A short blip never gets this far.
2. A **run** starts. The run knows which trigger fired (`trigger.id` is `degraded`) and what the event said (`trigger.payload.systemName` is `Payments API`).
3. The `choose` step takes the first branch. The step with id `open_incident` creates the incident and **produces an artifact**: the incident it created, readable as `artifacts.open_incident.incident`.
4. Later the system recovers. The `recovered` trigger starts a **second run** for the same system.
5. This run takes the second branch. `artifacts.open_incident.incident.incidentId` still points to the incident from the first run, because both runs are about the same system (see [Context](#context-what-a-run-is-about)). The incident is resolved.

The rest of this page explains each of these pieces.

## The building blocks

Every automation is made of:

- **Trigger(s)**: what starts a run.
- **Conditions** (optional): gates that decide whether the run should proceed.
- **Actions** (steps): the ordered work a run performs.
- **A service account** (`runAs`): the identity it runs as (required, see [Who an automation runs as](#who-an-automation-runs-as)).
- **A mode**: how overlapping runs are handled.

## Triggers

A trigger is the entry point. The kinds you will use most:

- **Schedules**: a cron pattern (`0 9 * * 1` for Monday 9am) or a fixed interval.
- **State changes**: an incident was created, updated, or resolved; a system became degraded, healthy, or changed health.
- **Numeric thresholds**: a metric (latency, p95, a collector value) crossed an above/below bound.
- **External systems**: for example a Jira issue was created, gained or lost a label, or was closed. See [React to Jira issues](/checkstack/user-guide/guides/react-to-jira-issues/).

Triggers can be refined so they fire only when you mean it:

- A **filter** narrows a trigger to specific cases (only critical severity, only one system). The editor builds it from conditions: pick a field from the event's payload, an operator (equals, is one of, contains, is set, ...) and a value. An **Expression** tab is there for anything more advanced. See [the condition builder](/checkstack/developer-guide/backend/automations/primitives/#the-condition-builder).
- A **dwell** ("for") fires only if the condition still holds after a duration, so a one-off blip is ignored.
- A **rate gate** ("window") fires only after N occurrences in M minutes, per system.

An automation can have several triggers. Give each a short **ID** (`degraded`, `recovered`) and branch on `trigger.id` to do different work for each, as in the first example. Some triggers also put the phase into the payload, so one trigger covers a whole lifecycle. **Jira issue lifecycle**, for example, sets `trigger.payload.lifecycle` to `opened`, `updated` or `closed`.

The exact triggers available depend on which plugins are installed; the editor's trigger picker shows the live list.

## What a run knows

Every run has a small set of data you can use in step configuration and in conditions:

| Name | What it is | Example |
|------|------------|---------|
| `trigger.id` | The ID of the trigger that started this run. | `trigger.id == 'recovered'` |
| `trigger.payload.*` | What the event said. Each trigger documents its fields, and the editor lists them. | `trigger.payload.systemName` |
| `artifacts.<step id>.<name>.*` | What an earlier step produced: in this run, or for the same context in an earlier run. | `artifacts.open_incident.incident.incidentId` |
| `variables.*` | Values you define with a **Variables** step. | `variables.owner` |
| `health.system.*` | Live state of the system the run is about (status, how long, in maintenance). | `health.system.in_maintenance` |
| `now` | When the run started (ISO time). | `now` |

### Templates vs expressions

Where you use this data decides how you write it:

| Where | Write | Example |
|-------|-------|---------|
| A step's configuration (titles, messages, ids) | A **template**: text with `{{ }}` around each value | `{{ trigger.payload.issueKey }}: {{ trigger.payload.summary }}` |
| Trigger filters, conditions, `choose` branches | A bare **expression**, no `{{ }}` | `trigger.payload.severity == 'critical'` |

A template produces text. An expression produces yes or no. In both, start typing a field name (`issueKey`, `incidentId`, `status`) and the editor suggests matching fields. Below the list it explains the highlighted one, including which step a value comes from. Templates also support filters: `{{ trigger.payload.changes.fields | join(', ') }}`.

> [!IMPORTANT]
> To check that something exists, use it directly: `trigger.id == 'recovered' && artifacts.open_incident.incident.incidentId`. Do not write `!= null`. A missing value is `undefined`, and `undefined != null` is `true` in automation expressions, so the check would pass even when there is no incident.

## How steps reference each other: artifacts

A step that creates something, such as an incident or a Jira ticket, **produces an artifact**: a typed record of what it created. You read it as `artifacts.<step id>.<artifact name>.<field>`:

- `<step id>` is the step's **Id** (under **Advanced** in the step's panel). Name it after what it creates: `open_incident`, `file_ticket`.
- `<artifact name>` is the kind of artifact (`incident`, `issue`, `analysis`).
- `<field>` is one of its fields (`incidentId`, `issueKey`, `issueUrl`).

The editor shows this on the step's card. A producing step reads, for example, **Create incident · create → artifacts.open_incident**, so you can see what to type elsewhere.

Fields that hold a system, incident, maintenance, user, health check or dependency show a **picker** of the ones you can see. Each picker has a **Use a template** switch for values that come from the run, such as `{{ trigger.payload.systemId }}` or `{{ artifacts.open_incident.incident.incidentId }}`. A field whose stored value is a template, or an ID that no longer exists, opens in template mode, so you always see what is saved.

Some actions also pick up the matching artifact on their own. **Resolve incident** without an incident id resolves the incident an earlier step created. Writing the reference explicitly is clearer, and it works in any step, for example a notification or a Jira comment that mentions the incident.

## Context: what a run is about

Most triggers are about one thing: a system, an incident, a Jira issue. That thing is the run's **context** (internally, its *context key*). Context matters in three places:

- **Artifacts from earlier runs.** When a run starts, `artifacts.<step id>` already holds what that step produced *for the same context* in an earlier run of the same automation. That is how the "recovered" run in the first example finds the incident the "degraded" run created, and how the Jira template's "closed" run finds the incident for that ticket. Runs about other systems or issues never see it. In the editor these references are marked *From step "Create incident" in an earlier run for the same issue*.
- **Concurrency.** With `concurrency_scope: context_key`, the mode applies per system or per issue instead of to the whole automation.
- **Waiting.** A **Wait for trigger** step waits for the next event about the same context by default.

Schedules and other triggers that are not about one thing have no context. Their runs start with no artifacts.

Because a system trigger's context is the system id, Checkstack can list every run **for a system**: `automation.listRunsForSystem` returns the runs whose context is that system, newest first and grouped by automation, and the system page shows them. You only see automations you can read.

## Actions

Actions are the work. Depending on the plugins you have installed, an action can:

- Write to the run log, or send a notification to a user (built in).
- Open, update, or resolve an [incident](/checkstack/user-guide/concepts/incidents/).
- Post to Microsoft Teams or Webex, send a webhook, or file and update a Jira issue (via [integrations](/checkstack/user-guide/concepts/integrations/)).
- Run a shell or TypeScript script for anything not covered by a built-in action.
- Run a bounded AI agent (see [The AI analyze action](#the-ai-analyze-action)).

Actions run in order. If one fails, the run stops there, unless the step's **On failure** setting (under **Advanced**) is **Continue on error**.

> [!TIP]
> For a system Checkstack already integrates with, use that integration's action with a real connection rather than hand-rolling an HTTP request from a script. The integration handles auth, retries, and credentials for you.

## Control flow

Steps are composed with blocks (the **Blocks** tab of **Add step**):

- **Choose (if / else)**: branch; only the first matching branch runs.
- **Parallel**: run several steps at once and wait for all of them.
- **Repeat**: loop over a list, a count, or until a condition holds.
- **Delay**: pause for a fixed time; the run suspends durably and resumes later.
- **Wait for trigger / Wait until**: suspend until a matching event arrives or a condition becomes true, then continue.
- **Condition (guard)**: stop the run here unless a condition holds.
- **Stop**: end the run early, optionally as an error.

A run that is waiting survives restarts: Checkstack stores where it stopped and resumes it later.

## Conditions

A condition is a side-effect-free gate. It never performs I/O or changes state; it only decides yes or no. Use conditions for pre-run gates ("only during business hours", "only if severity is critical") and mid-run guards. They can be combined with and / or / not, and include structured forms for numeric comparisons, time-of-day and weekday windows, and system status.

> [!IMPORTANT]
> Model a decision (such as "only if there is no open ticket") as a condition over a prior query action's result, not as an action that performs I/O. Keeping decisions side-effect-free is what makes a run safe to re-evaluate.

## Who an automation runs as

Every automation runs as a **service account**: an application identity with its own permissions, not your account. This is the platform's main safety boundary for automations.

- Every action authenticates as that service account, so an automation can never do more than its account is allowed.
- You can only choose a service account whose permissions are a **subset of your own**. You can never grant an automation more authority than you hold.
- The same check applies when you change the **actions or triggers** of an automation that already runs as a service account: you can only rewrite what it does if you could have chosen that account yourself. Renaming, regrouping, or enabling and disabling it does not need this.
- Referencing a secret (`${{ secrets.NAME }}`, or a script action's secret-to-env mapping) that the automation did not already use requires the global automation manage permission or the **Reference secrets in configurations you author** (`secrets.secret-reference.operate`) permission.
- Individual actions require specific permissions. An integration action like "create a Jira issue" needs that capability granted to the service account's role, and the platform checks this before the action runs (and again when the assistant proposes the automation), so a missing permission shows up as a clear error rather than a first-run failure.

If more than one service account qualifies, you choose which to use. See [API keys and service accounts](/checkstack/user-guide/reference/api-keys/) for creating and granting them.

## Who can see and change an automation

An automation is not attached to a system, so it does not follow a team's role on a system. Access is the global automation permissions plus direct grants: a team that owns or is granted an automation sees, runs or changes it according to its role on that automation. Pick an owning team when you create one. What the automation can touch is limited separately by the service account it runs as.

## The AI analyze action

The `ai_analyze` action runs a bounded AI agent on the automation's context (the trigger payload and any artifacts from earlier steps). It investigates and acts through the same tools the chat assistant uses, but as the automation's service account, so it can never exceed that identity's permissions. It can emit a structured field (for example a `severity`) that a following `choose` branches on, keeping the decision visible in the automation rather than hidden in a prompt.

## Modes

When an automation fires again while an earlier run is still going, the **mode** decides what happens:

- `single`: ignore the new event while a run is in progress.
- `parallel`: start another run, up to **Max concurrent runs**.
- `queued`: accept the new run up to **Max concurrent runs** (today it behaves like `parallel`).
- `restart`: cancel the in-flight run and start fresh.

With `concurrency_scope: context_key` the mode applies per context (per system, per issue) instead of to the whole automation.

## Build, test, and debug

**Start from a template.** **New automation** on the Automations page opens the **Templates** tab (`/automations/templates`), a gallery of ready-made automations (for example *Mirror Jira issues as incidents* or *Page on-call on sustained degradation*). Picking one opens it in the editor with placeholders to fill in. Nothing is saved until you click **Save**. **Start blank** opens an empty editor.

**Start from the empty state.** With no automations yet, the list offers three ways in: **Start from a template**, **Describe it to the assistant** (for example *When a critical incident is created, open a Jira issue and notify the on-call channel*), or **Start blank**. The editor reads top to bottom as the sentence it builds: **Triggers (when)**, **Conditions (if)**, **Actions (then)**.

**Use the "i" buttons.** Most fields have a small **i** button next to the label. Click it (or press Enter or Space while it is focused) for a short explanation: what the field does, how it works, an example, and a link to these docs. Press Escape to close it. The same explanations are given to the AI assistant, so it describes fields the way the editor does. Fields that come from an integration can carry the same help.

**Pick fields instead of typing paths.** In a trigger filter, press the field box to open the list of fields the event really carries. Each field shows its type and an **Example** value, so `trigger.payload.status` reads as `"open"` rather than a bare path. In a free-form condition, the **fx** button opens the same variables as a tree.

**Check a filter before you save.** Under a trigger filter, **Test with a sample event** shows an example payload built from the event's fields. Edit it and the editor tells you at once whether the trigger would fire. Nothing runs and nothing is sent. Conditions are bare expressions, so if you paste `{{ }}` into one the field says so and offers **Remove them for me**.

**Edit visually or as YAML.** The editor has a **Visual** builder and a **YAML** tab that edit the same definition. A new draft starts calm: next to **Save** a neutral "things to finish before saving" list shows what is still missing, and fields only turn red after you edit and leave them. Press **Save** to reveal every problem at once (the list switches to "issues to fix", the affected cards get a red badge, and focus jumps to the first one).

**Ask the assistant.** The chat [assistant](/checkstack/user-guide/) can propose an automation for you. It looks up real service accounts, connections, and integration fields before drafting, and validates the result, so you review a working automation on a confirm card. **Describe it to the assistant** on the empty state, and **Ask the assistant to change this** in the editor, open the Assistant panel with the prompt already typed (and, in the editor, your current draft attached as YAML). Nothing is sent until you press send.

**See example values.** The **fx** picker and `{{` completion show an example next to each variable, and the picker names where they come from: *from last run at ...* for an automation that already ran (secret-looking values are shown as `[redacted]`), or *built from the trigger's schema (not real data)* for a new one.

**Test one step.** Open a step and use **Test this step** below its settings. It runs as the automation's service account against fake data you can edit (the trigger payload and earlier step outputs, pre-filled from the last run). **Preview inputs** shows exactly what the step would receive and runs nothing. **Dry run** simulates the step: it checks the target exists and that the service account may act on it, then shows a summary and the exact request, payload or before/after change the step would use. Nothing is written or sent, no external service is contacted, and secrets are hidden. Every step supports it except the script steps (**Run shell command** and **Run script**), which have their own test panel; the button is disabled for a step that cannot be simulated. **Run for real...** first shows the rendered inputs and asks you to confirm, because the step has real side effects. Save the automation first: the test needs its service account.

Steps with a dry run: Log message, Notify user, AI analysis (the model is not called), Update system metadata, Create / Resolve / Update status / Add update on an incident, Schedule / Update / Add update / Set system / Clear system maintenance, Send notification, Add / Remove dependency, Run now / Enable / Disable a health-check assignment, Send webhook, Post to Teams or Webex, and the Jira steps (create issue, transition, comment, search). Jira dry runs cannot check what only Jira knows (for example whether a transition is available on an issue), and the dry run says so.

**Test.**

- **Run now** on a saved automation opens a dialog: choose which trigger to simulate and edit the event payload. It is pre-filled from that trigger's most recent run (a real example), or with the trigger's fields if it has never fired. You can also test by causing the real event, for example a test ticket in Jira.
- The **Playground** tab of the Automations page evaluates a template or condition against sample JSON, so you can try `{{ }}` templates and filters without running anything.

**Debug.** The **Automations** list shows each automation's **Last run** (status and when), so a failing one stands out. **Runs** on an automation lists its runs, each labelled with its trigger and what it was about (*Jira issue lifecycle · OPS-42 · closed*). The **Runs** tab of the Automations page (`/automations/runs`) lists every automation's runs in one place, filterable by outcome, so you can find all failed runs at once. It needs the global automation read permission; team members use each automation's own **Runs**. A run's page shows:

- a **What happened** panel: the run in plain words, with the trigger that fired, whether its filter matched (with the actual values), which condition stopped the run, and for each failed step the reason and a suggested fix. **Explain with the assistant** opens the assistant with the run as context, and **Check this event** re-checks the run's event against the automation's triggers,
- the trigger payload it started with,
- every step by name and position (*Resolve incident · Step 1 › branch 3 › step 1*) with its status, attempts, and error message,
- the artifacts it produced.

**It did not fire.** On an automation, **Check an event** tests an event against its triggers and conditions without running anything. It uses the automation's most recent real event (or an example built from the trigger's schema if it never ran), and you can paste another payload. It says which trigger accepts or rejects the event, and for a filter that does not match, which part fails and the value the event actually had. Dwell (`for`) and count windows depend on history, so they are named but not simulated.

A template's placeholders (`REPLACE_...`) and other problems are listed next to **Save** as plain sentences, for example *Trigger 1: Project key: Replace the template placeholder REPLACE_PROJECT with a real value.*

When a step failed, its error is shown inline. A missing permission names the access rule the service account needs.

Automations can also be declared in Git as an `Automation` entity kind. A Git-managed automation is read-only in the editor. See the [GitOps entity kinds reference](/checkstack/user-guide/reference/gitops-kinds/).

## Worked examples

- [Build your first automation](/checkstack/user-guide/guides/build-your-first-automation/): the first example on this page, click by click.
- [React to Jira issues](/checkstack/user-guide/guides/react-to-jira-issues/): mirror each Jira ticket as an incident that opens, updates, and resolves with the ticket.
- [Build auto-incident automations](/checkstack/user-guide/guides/customise-auto-incident/): sustained-unhealthy and flapping recipes.

## Where to go next

- **Triggers from health.** Read [Health checks](/checkstack/user-guide/concepts/health-checks/) and [SLOs](/checkstack/user-guide/concepts/slo/) for common trigger sources.
- **Where actions land.** See [Integrations](/checkstack/user-guide/concepts/integrations/) and [Notifications](/checkstack/user-guide/concepts/notifications/).
- **Run as.** See [API keys and service accounts](/checkstack/user-guide/reference/api-keys/).
- **Every primitive in detail.** The [primitives reference](/checkstack/developer-guide/backend/automations/primitives/) documents each trigger, step, and condition shape.
