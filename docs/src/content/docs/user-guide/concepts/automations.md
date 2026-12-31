---
title: Automations
description: How automations work - triggers, the data a run sees, how steps reference each other, and how to build, test, and debug one - with worked examples.
---

An automation wires a trigger to an ordered set of actions, so Checkstack does not just tell you something happened, it reacts. "When a system stays degraded for ten minutes, open an incident, and resolve it when the system recovers" is one automation. "Mirror every Jira ticket labeled `checkstack` as an incident" is another. This page explains how automations work, using examples throughout. To build one click by click, follow [Build your first automation](/checkstack/user-guide/guides/build-your-first-automation/).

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
3. The `choose` step takes the first branch. The step with id `open_incident` creates the incident and **has a result**: the incident it created, readable as `artifacts.open_incident.incident`.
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

- **Schedules**: a cron pattern (`0 9 * * 1` for Monday 9am) or a fixed interval. A cron pattern is read in the time zone of the server that runs Checkstack.
- **State changes**: an incident was created, updated, or resolved; a system became degraded, healthy, or changed health.
- **Numeric thresholds**: a metric (latency, p95, a collector value) crossed an above/below bound.
- **Problems**: a [problem](/checkstack/user-guide/concepts/problems/) of any kind opened, escalated, started flapping, recovered or closed. See [React to problems](/checkstack/user-guide/concepts/problems/#react-to-problems-with-automations).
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
| `subject.systems` / `subject.system` | The systems the run is about ("this run's system"), and the first of them. See [this run's system](/checkstack/user-guide/guides/targets-and-outcomes/#check-this-runs-system). | `subject.system` |
| `health.system.*` | Live state of the system the run is about (status, how long, in maintenance). | `health.system.in_maintenance` |
| `now` | When the run started (ISO time). | `now` |

### Templates vs expressions

Where you use this data decides how you write it:

| Where | Write | Example |
|-------|-------|---------|
| A step's configuration (titles, messages, ids) | A **template**: text with `{{ }}` around each value | `{{ trigger.payload.issueKey }}: {{ trigger.payload.summary }}` |
| Trigger filters, conditions, `choose` branches | A bare **expression**, no `{{ }}` | `trigger.payload.severity == 'critical'` |

A template produces text. An expression produces yes or no. In both, start typing a field name (`issueKey`, `incidentId`, `status`) and the editor suggests matching fields. Below the list it explains the highlighted one, including which step a value comes from. Templates also support filters: `{{ trigger.payload.changes.fields | join(', ') }}`. In a URL or a form data body, end the reference with `| urlencode` so a value with spaces, `&` or `+` arrives unchanged; the form data editor adds it for you.

> [!IMPORTANT]
> To check that something exists, use it directly: `trigger.id == 'recovered' && artifacts.open_incident.incident.incidentId`. Do not write `!= null`. A missing value is `undefined`, and `undefined != null` is `true` in automation expressions, so the check would pass even when there is no incident.

## How steps use each other's results

A step that creates something, such as an incident or a Jira ticket, **has a result**: a record of what it created. You read it as `artifacts.<step id>.<result name>.<field>`:

- `<step id>` is the step's **Name in templates** (under **Advanced** in the step's panel). Name it after what it creates: `open_incident`, `file_ticket`.
- `<result name>` is the kind of result (`incident`, `issue`, `analysis`).
- `<field>` is one of its fields (`incidentId`, `issueKey`, `issueUrl`).

Type `{{` in a field and the editor suggests the results you can use there. When another step uses a result, the card of the step that creates it says *later steps use its result*.

Fields that hold a system, incident, maintenance, user, health check or dependency show a **picker** of the ones you can see. Each picker has a **Use a template** switch for values that come from the run, such as `{{ trigger.payload.systemId }}` or `{{ artifacts.open_incident.incident.incidentId }}`. A field whose stored value is a template, or an ID that no longer exists, opens in template mode, so you always see what is saved.

Some actions also pick up the matching result on their own. **Resolve incident** without an incident id resolves the incident an earlier step created. Writing the reference explicitly is clearer, and it works in any step, for example a notification or a Jira comment that mentions the incident.

## Context: what a run is about

Most triggers are about one thing: a system, an incident, a Jira issue. That thing is the run's **context** (internally, its *context key*). Context matters in three places:

- **Results from earlier runs.** When a run starts, `artifacts.<step id>` already holds what that step produced *for the same context* in an earlier run of the same automation. That is how the "recovered" run in the first example finds the incident the "degraded" run created. Runs about other systems or issues never see it. In the editor these references are marked *From step "Create incident" in an earlier run for the same issue*.
- **Concurrency.** With `concurrency_scope: context_key`, the mode applies per system or per issue instead of to the whole automation.
- **Waiting.** A **Wait for trigger** step waits for the next event about the same context by default.

Schedules and other triggers that are not about one thing have no context. Their runs start with no results, and a step that picks up a result on its own (such as **Resolve incident** without an id) only sees what an earlier step of the same run produced.

Finished runs and their results are deleted after the run retention (90 days by default, see [retention and limits](/checkstack/user-guide/reference/retention-and-limits/#automation-run-retention)). The newest result for each context, the newest open result for each key, and every open incident or maintenance window are kept regardless, so a later run still finds them.

Separately from the context, a run has a **subject**: the set of systems it is about. An outcome trigger or a trigger whose event names a system sets it when the run starts, and a **Set this run's system** step (`set_subject`) can set it later, for example from the incident an earlier step opened. Conditions on **This run's system** (`target: { subject: true }`) read it, and **Explain run** shows it. Runs from before subjects existed have none.

### Continue work across runs

Each result also gets a **key**: what it is about. By default it is the run's system when the run is about exactly one system, otherwise the run's context, otherwise none. A result is **open** until it is closed. An incident closes on its own when it is resolved or deleted, and a maintenance window when it ends or is canceled. Other results stay open until a **Close a result** step closes them.

To continue work an earlier run started, add a **Find a result** step (`find_artifact`). It looks up the newest result of a type and binds it as `artifacts.<step id>.<name>`, exactly like a step that produced it:

```yaml
actions:
  # The open Jira issue an earlier run of this automation filed for this system.
  - id: open_issue
    find_artifact:
      type: integration-jira.issue
      key: subject        # this run's system; or a template, or leave out for any key
      state: open         # open (default), closed, or any
      from: this_automation  # or any_automation, or an automation id
  - choose:
      - when: "artifacts.open_issue.issue.issueKey"
        sequence:
          - action: integration-jira.add_comment
            config:
              connectionId: jira-prod
              issueKey: "{{ artifacts.open_issue.issue.issueKey }}"
              body: "The system recovered."
          - close_artifact:
              artifact: "{{ artifacts.open_issue.issue }}"
```

- **Nothing found** is not an error: the reference is empty, so branch on it with a `choose` as above.
- **`from: any_automation`** or an automation id reads other automations' results. The automation's service account needs read access to them; otherwise the step finds nothing, or fails for a named automation it cannot read.
- **`key: subject`** needs a run about a system: an outcome trigger, a trigger about a system, or a **Set this run's system** step before it. Validation warns otherwise.
- **Close a result** (`close_artifact`) closes a result of this automation, named like any reference. It does nothing when the reference is empty or the result is already closed.
- A found incident can feed **Set this run's system** (`set_subject: { from: "{{ artifacts.<id>.incident }}" }`).
- **Explain run** shows what each find searched (type, automations, keys, state) and what it matched.

Unlike the results from earlier runs for the same context, a find works across contexts and automations and respects whether the work is still open. Use it when the later run is about the same system but not the same context, or when another automation did the earlier work.

### Where to see the results

Open an automation and click **Results** to see what its steps created, newest first:

- **What**: what kind of result it is (Incident, Jira issue, ...).
- **About**: what it is about. A system shows its name and links to its page.
- **State**: **Open**, or **Closed** with the time it closed.
- **Created** and **Run**: when it was produced and a link to the run that produced it.

The list shows open results by default. Use the **State** filter for closed ones (or all), the **Type** filter to narrow it to one kind, and **Load more** for older ones. Expand a row to read the data as fields; **All data** shows the exact shape, which is what a template such as `{{ artifacts.open_issue.issue.issueKey }}` reads. The page needs the same access as the automation itself.

A system's page shows the other side: its **Automations** tab has an **Automation records** section with every open result whose key is that system, grouped by automation (for example the Jira issue a triage automation filed). Each group links to that automation's Results tab, filtered to the system. The section only lists automations you can read, and it is hidden when there are none.

Checkstack also lists every run **about a system**: `automation.listRunsForSystem` returns them newest first and grouped by automation, and the system page shows them. A run is about a system when its trigger names the system, directly or through what happened (an incident of that system), or when a **Set this run's system** step made it so. You only see automations you can read.

## Actions

Actions are the work. Depending on the plugins you have installed, an action can:

- Write to the run log, or send a notification to a user (built in).
- Open, update, or resolve an [incident](/checkstack/user-guide/concepts/incidents/).
- Post to Microsoft Teams or Webex, send a webhook, or file and update a Jira issue (via [integrations](/checkstack/user-guide/concepts/integrations/)).
- Run a shell or TypeScript script for anything not covered by a built-in action.
- Run a bounded AI agent (see [The AI analyze action](#the-ai-analyze-action)).

Actions run in order. If one fails, the run stops there, unless the step's **If this step fails** setting (under **Advanced**) is **Go on with the next step**. A run that went on after a failed step ends as **Finished with errors**, never as succeeded, and names the step.

> [!TIP]
> For a system Checkstack already integrates with, use that integration's action with a real connection rather than hand-rolling an HTTP request from a script. The integration handles auth, retries, and credentials for you.

## Control flow

Steps are composed with blocks (the **Building blocks** tab of **Add step**):

- **Choose (if / else)**: branch; only the first matching branch runs.
- **Parallel**: run several steps at once and wait for all of them.
- **Repeat**: loop over a list, a count, or until a condition holds.
- **Delay**: pause for a fixed time; the run suspends durably and resumes later.
- **Wait for trigger / Wait until**: suspend until a matching event arrives or a condition becomes true, then continue.
- **Condition**: stop the run here unless a condition holds.
- **Set this run's system**: make the run about the systems of an earlier step's output or a list of ids, for conditions on this run's system.
- **Find a result / Close a result**: look up what an earlier run created and mark it done (see [Continue work across runs](#continue-work-across-runs)). Both are under **Data**.
- **Stop**: end the run early, optionally as an error.

A run that is waiting survives restarts: Checkstack stores where it stopped and resumes it later.

## Conditions

A condition is a side-effect-free gate. It never performs I/O or changes state; it only decides yes or no. Use conditions for pre-run gates ("only during business hours", "only if severity is critical") and mid-run guards. They can be combined with and / or / not, and include structured forms for numeric comparisons, time-of-day and weekday windows, and system status.

> [!IMPORTANT]
> Model a decision (such as "only if there is no open ticket") as a condition over a prior query action's result, not as an action that performs I/O. Keeping decisions side-effect-free is what makes a run safe to re-evaluate.

## Outcome triggers and conditions

An outcome is a purpose-built trigger over a target of systems, such as "System goes down" for every system in the payments group. A state outcome is also a condition ("System is down"), so the same block answers "did it just happen?" and "is it true now?". This list is the reference for the outcomes the built-in plugins contribute; the id is what a stored or GitOps automation names.

| Id | Trigger | Condition | Parameters | Targets |
| --- | --- | --- | --- | --- |
| `healthcheck.system_becomes_unhealthy` | System goes down | System is down | `includeDegraded` (default `false`) | systems, groups, environments, teams |
| `healthcheck.system_becomes_degraded` | System becomes degraded | System is degraded | - | systems, groups, environments, teams |
| `healthcheck.system_recovers` | System recovers | System is up | - | systems, groups, environments, teams |
| `incident.incident_opened` | Incident opened | - (event only) | `minSeverity` (default `minor`) | systems, groups, teams |
| `incident.incident_open` | - (condition only) | System has an open incident | `minSeverity` (default `minor`) | systems, groups, teams |
| `incident.incident_resolved` | Incident resolved | - | - | systems, groups, teams |
| `maintenance.maintenance_starts` | Maintenance starts | System is in maintenance | - | systems, groups, teams |
| `maintenance.maintenance_ends` | Maintenance ends | - | - | systems, groups, teams |
| `slo.error_budget_below` | SLO has less than X% downtime left | SLO has less than X% downtime left | `percent` 0-100 (default `25`) | systems, groups, teams |
| `anomaly.anomaly_detected` | Anomaly detected | System has an active anomaly | `minSeverity`: `suspicious` or `confirmed` (default `confirmed`) | systems, groups, environments, teams |

```yaml
triggers:
  - event: healthcheck.system_becomes_unhealthy
    target:
      groups: [grp_payments]
      environments: [env_prod]
    config: { includeDegraded: true }
    for: { minutes: 5 }
```

- With an environment in the target, health and anomaly outcomes match only that environment's slice of a system, not the system as a whole.
- A condition `for:` (held for at least a duration) works for every condition above except "SLO has less than X% downtime left", which changes continuously and has no "held since" time.
- The SLO outcome is evaluated whenever the budget is recalculated: when downtime starts, ends or is reattributed, at the daily snapshot, and every 5 minutes for every objective with ongoing downtime. During a long outage the crossing is therefore reported within 5 minutes of the budget falling below the threshold. The first evaluation of a new objective only records its starting budget.
- `incident.incident_open` is a condition only. To react when an incident is opened, use the `incident.incident_opened` trigger.
- An ignored anomaly does not count as active.
- In a condition, prefer the target **This run's system** (`subject: true`) over a fixed list, so a condition such as "not in maintenance" is about the system the run is about. See [this run's system](/checkstack/user-guide/guides/targets-and-outcomes/#check-this-runs-system).

## Who an automation runs as

Every automation runs as a **service account**: an application identity with its own permissions, not your account. This is the platform's main safety boundary for automations.

- Every action authenticates as that service account, so an automation can never do more than its account is allowed.
- A step that changes something needs the same right on that object as a person who does it: a global permission, or a role of the account's team on the system, incident, maintenance or dependency. An object marked private needs the team role. Without it the step fails and names the missing permission, and a dry run says the same.
- An event only starts or resumes the automation when its service account may **read** what the event is about, for example every system it names. State conditions, and the state a run sees, follow the same rule: what the account may not read counts as unknown. **Check an event** says when this is why nothing happened.
- The health check triggers (**Health check failed** and the numeric threshold) also need read access to the health check. The collected `result` is only in the event when the account may manage that check. The **SLO weekly digest** needs the permission to read SLOs and lists only systems and objectives the account may read. **On-call changed** needs read access to the schedule.
- The problem triggers (**Problem opened** and the others) need what opening the problem needs: the permission of its source, for example to read satellites or that SLO, and read access to its system when it has one. The maintenance window triggers need read access to the maintenance as well as its systems. The anomaly triggers need the permission to view anomalies, the on-call alert triggers the permission to see on-call alerts, and **SLO achievement unlocked** the permission to read SLOs or a team role on the system.
- When the service account is deleted, the automation stops: nothing starts and a waiting run does not go on. Pick another account under **Run as**.
- You can only choose a service account whose permissions are a **subset of your own**, and that is only in teams you are in. You can never grant an automation more authority than you hold.
- The same check applies when you change the **actions or triggers** of an automation that already runs as a service account: you can only rewrite what it does if you could have chosen that account yourself. Renaming, regrouping, or enabling and disabling it does not need this.
- Referencing a secret (`${{ secrets.NAME }}`, or a script action's secret-to-env mapping) requires a role that lets you manage all automations, or the **Use secrets in configuration** permission. Without it you can still edit an automation that uses secrets, as long as each secret is used just as before: in the same kind of step, sent to the same address, read by the same script. Using it in another step, or changing the address or the script that gets it, needs the permission or the value typed again. The address is compared as it is written: when it contains a template, changing the values the template reads is not noticed. Write the address of a step that uses a secret in full.
- Credential fields of a step (such as the bearer token, Basic password or auth header value of **Send webhook**) accept either a typed value or a `${{ secrets.NAME }}` reference. A typed value is moved into encrypted storage when you save and is never shown again: the editor, the API and the assistant only see an opaque placeholder, and saving without touching the field keeps it. A reference is resolved right before the step runs. Neither appears in run output, dry runs or **Test this step** results, and a reference that cannot be resolved fails the step instead of sending the reference text.
- Individual actions require specific permissions. An integration action like "create a Jira issue" needs that capability granted to the service account's role, and the platform checks this before the action runs (and again when the assistant proposes the automation), so a missing permission shows up as a clear error rather than a first-run failure. Some triggers need one too: the Jira issue triggers need the permission to search Jira issues.

If more than one service account qualifies, you choose which to use. See [API keys and service accounts](/checkstack/user-guide/reference/api-keys/) for creating and granting them.

## Who can see and change an automation

An automation is not attached to a system, so it does not follow a team's role on a system. Access is the global automation permissions plus direct grants: a team that owns or is granted an automation sees, runs or changes it according to its role on that automation. Pick an owning team when you create one. What the automation can touch is limited separately by the service account it runs as.

## The AI analyze action

The `ai_analyze` action runs a bounded AI agent on the automation's context (the event and the results of earlier steps). It investigates and acts through the same tools the chat assistant uses, but as the automation's service account, so it can never exceed that identity's permissions. The service account also needs the permission to use the assistant (`ai.chat.read`): saving, testing and running the step check it. It can emit a structured field (for example a `severity`) that a following `choose` branches on, keeping the decision visible in the automation rather than hidden in a prompt.

## Modes

When an automation fires again while an earlier run is still going, the **mode** decides what happens:

- `single`: ignore the new event while a run is in progress. A run that waits (a delay, a wait step, a step that is tried again later) is in progress too, so use `parallel` when every event must be delivered.
- `parallel`: start another run, up to the most runs at the same time (`max_runs`).
- `queued`: run one at a time. A new event waits and its run starts when the run before it has ended, in the order the events arrived. `max_runs` is not used.
- `restart`: cancel the in-flight run and start fresh. A step that is being executed at that moment finishes, and no further step of the old run starts. The same happens when you cancel a run yourself.

With `concurrency_scope: context_key` the mode applies per context (per system, per issue) instead of to the whole automation.

In the editor these are under **Advanced**. **If it is already running** offers **Skip the new event** (`single`), **Run both** (`parallel`), **Wait, then run** (`queued`) and **Stop the old run** (`restart`). **What counts as already running** is **Any run of this automation** or **A run about the same thing**. **Most runs at the same time** appears only for `parallel`, which is the one that uses it.

In `single` and `parallel` mode, an event that arrives while the automation is busy starts nothing and leaves no run. Use `queued` when every event must be handled.

The automation page counts these events: **Skipped 3 events while a run was active, last at ...**, with a link to the setting. The count starts over when you change **If it is already running**, **What counts as already running** or **Most runs at the same time**. The assistant reads the same count as `skippedEvents`.

### Waiting runs (`queued`)

A waiting run is in the run list as **Waiting for the run before it**. You can open it and press **Cancel run**; the next one then takes its turn.

- **The event is judged when it arrives.** The trigger filter and the conditions are evaluated once, then. The run keeps the data of the event as it was at that moment. Live state, and results of earlier runs, are read when the run starts.
- **A run that waits is in progress.** A run that sits in a delay or a wait step keeps the next one waiting until it ends.
- **Every end counts.** The next run starts after a run succeeded, failed, was canceled or timed out. It also survives a restart of Checkstack. If starting it gets lost, a periodic check starts it within about a minute.
- **The queue has a limit.** At most 100 runs wait per concurrency group (the whole automation, or one system or issue), and at most 1000 per automation. An event beyond that is counted like other skipped events. The run list gets one run with the status **Skipped** and the reason for each filled queue, not one per event.
- **Turning an automation off cancels what waits.** Deleting it removes its runs.
- **Runs you start by hand do not wait**, but events wait for them.

A step that opens something your next run must see is safe in this mode: the next run starts only after the previous one has ended.

## When a step or a server fails

- **A step that can work later is tried again.** When a service answers that it is busy, or cannot be reached, a step such as **Send webhook** runs again up to three times, after the time the service asks for (at most one hour). Until then the run is shown as waiting. The receiver of a webhook can therefore get the same request twice.
- **An event is not lost to a short outage.** When Checkstack cannot read what it needs to decide about an event, the event is handled again a little later. The repetition does not start a second run.
- **A run continues on another server.** When the server that executes a run stops, another one continues it after a minute or two. The step that was interrupted runs again, so a step that has an effect outside Checkstack can have it twice.
- **A condition that cannot be evaluated is visible.** When a filter, a condition or a duration of a trigger fails (an unknown filter in a template, for example), the event leaves a failed run with the reason, instead of nothing.

## Durations in the editor

Every time span in the editor (a delay, a wait step's timeout, a dwell, a rate window) is one duration input: quick picks for the common values, or a number with a unit picker. The value is stored as the definition already stores it (`delay.seconds`, `timeout_seconds`, `window.minutes`, a `for:` object such as `{ minutes: 5 }`), so YAML and GitOps files do not change. A value outside the allowed range shows the allowed limits under the input. A wait step's timeout is optional: switch off **Stop waiting after** to wait until the run resumes.

## Build, test, and debug

**Start from a template.** **New automation** on the Automations page opens the **Templates** tab (`/automations/templates`), a gallery of ready-made automations (for example *Mirror Jira issues as incidents* or *Open an incident when a system stays down*). Picking one opens it in the editor with placeholders to fill in, including the systems an outcome trigger watches (its target). Nothing is saved until you click **Create automation**. Templates cover what Checkstack does not do on its own; to be told about health changes, incidents or maintenance, subscribe to [notifications](/checkstack/user-guide/concepts/notifications/) instead. **Start blank** opens an empty editor.

**Start from the empty state.** With no automations yet, the list offers three ways in: **Start from a template**, **Describe it to the assistant** (for example *When a critical incident is created, open a Jira issue and notify the on-call channel*), or **Start blank**. The editor reads top to bottom as the sentence it builds: **Triggers (when)**, **Conditions (if)**, **Actions (then)**.

**Use the "i" buttons.** Most fields have a small **i** button next to the label. Click it (or press Enter or Space while it is focused) for a short explanation: what the field does, how it works, an example, and a link to these docs. Press Escape to close it. The same explanations are given to the AI assistant, so it describes fields the way the editor does. Fields that come from an integration can carry the same help.

**Pick fields instead of typing paths.** In a trigger filter, press the field box to open the list of fields the event really carries. Each field shows its type and an **Example** value, so `trigger.payload.status` reads as `"open"` rather than a bare path. In a free-form condition, the **fx** button opens the same variables as a tree.

**Choose the example data.** Above the triggers of a saved automation, **Example data** sets the data every test tool in the editor starts from: the filter test, **Test this step**, the script test panel, and the example values in the **fx** picker and `{{` completion. Pick **Latest run** (the default), one of the automation's recent runs (listed by time and status), or **Made-up example** for values built from the trigger's fields. A sentence next to the picker says where the values come from. Only this automation's own runs are offered, and fields that look like secrets are shown as `[redacted]`. If the run you picked is no longer stored, the editor says so and the tools use the made-up example instead.

**Check a filter before you save.** Under a trigger filter, **Test with a sample event** shows an example payload: the payload of the example run when that run was started by this trigger, otherwise one built from the event's fields. A line above the payload says which. Edit it and the editor tells you at once whether the trigger would fire. Nothing runs and nothing is sent. Conditions are bare expressions, so if you paste `{{ }}` into one the field says so and offers **Remove them for me**.

**Add triggers, conditions and steps.** Every **Add** button opens the same dialog, on the tab that fits where you clicked. Under Triggers and Conditions it opens on **Outcomes**: the [outcomes](#outcome-triggers-and-conditions) of this instance grouped by domain and worded as what happens ("System goes down") or, for a condition, as what is true ("System is in maintenance"). The problem triggers ("Problem opened", "Problem resolved" and the rest of the lifecycle) are listed there too, under **Problems**. Every other event is under **Events** next to it, and the generic checks under **Conditions**. Under Actions it offers **Actions**, **Building blocks**, **Conditions** and **Outcomes** (a condition added there becomes a condition step that stops the run unless it holds). On the Outcomes tab you can pick systems, groups, environments or teams first in **About (optional)**: the list then shows only the outcomes that can target them, and the one you add starts with that target. The list on the left is grouped and searchable; the right side describes the highlighted item, what it asks you to set, and has an **Add** button. Start typing anywhere in the dialog to search, use the Up and Down arrow keys to move through the list, and press Enter to add. The new item opens in the editor panel straight away.

**Set up an outcome.** An outcome trigger reads as a sentence: **When** [the systems you pick] → *System goes down*, **Start a run for** **Each** (every system it happens to gets its own run), **First** (one run, for the first system it happens to) or **All** (one run, when it is true for every system). First and All are offered only for outcomes that hold over time. Below come the outcome's own settings, and **More options** holds the name, the filter, how long it must last and how often it must happen. An outcome condition has the same target, its settings, **Passes if** **Any** or **All** of the targeted systems, and an optional minimum time the outcome must have held.

**Pick a target.** The target picker shows what you picked as chips, grouped by kind. Switch between **Systems**, **Groups**, **Environments** and **Teams** (only the kinds the outcome supports), search, and click a result or press Enter to add or remove it; Up and Down move through the results. Environments are a scope, shown as **Limit to environments**: alone they select every system linked to them, with another kind they narrow it. **Exclude...** opens a second set of chips for what to leave out. A chip next to the picker updates as you edit, for example *Matches 14 systems · 2 hidden*: hidden systems exist but you cannot see them, and they never count for a run. Problems that would block saving are listed under the chips. The picker only offers what you can see.

**Edit an item in the panel.** Click a trigger, condition or step to open its settings in a panel on the right, while the automation stays visible and scrollable on the left and the open row is highlighted. Drag the panel's left edge to make it wider or narrower, or focus the edge and use the Left and Right arrow keys; the editor remembers the width in this browser. A step inside a block (for example a step in a **Choose** branch) opens in the same panel with a breadcrumb such as *Choose > Branch 2 > Notify user*; use **Back** or a breadcrumb to go up. Press Escape or the close button to close the panel, and focus returns to the row. On a small screen the panel is a sheet at the bottom of the screen: drag its handle (or focus it and use the Up and Down arrow keys) to make it taller or shorter.

**Undo and redo.** Use the arrow buttons next to **Visual** and **YAML**, or press Ctrl+Z (Cmd+Z on a Mac) to undo and Ctrl+Y or Ctrl+Shift+Z (Cmd+Shift+Z) to redo. The editor keeps the last 75 steps. A burst of typing in one field counts as one step, and switching between **Visual** and **YAML** is a step too. While you type in a text field or the YAML editor, the shortcuts undo your typing in that field instead, as usual; the buttons always undo the whole editor. Saving or reloading the automation starts a fresh history.

**Edit visually or as YAML.** The editor has a **Visual** builder and a **YAML** tab that edit the same definition.

**Turn it on or off.** The switch next to the name is part of the draft: it takes effect when you save, and the bar at the bottom says whether the automation will be on.

**Save.** The bar at the bottom of the page has the one **Save changes** button (**Create automation** for a new one); Ctrl+S or Cmd+S does the same. A new draft starts calm: fields and cards only turn red after you edit and leave them. Saving with something missing names each problem in the bar, for example *Trigger 1: Pick the systems this is about*. Click one to open the card it belongs to. A saved automation that has a problem shows it on the card right away. **Discard changes** goes back to what is saved.

**Ask the assistant.** The chat [assistant](/checkstack/user-guide/) can propose an automation for you. It looks up real service accounts, connections, and integration fields before drafting, and validates the result, so you review a working automation on a confirm card. **Ask the assistant**, on the empty state and in the editor's **More actions** menu, opens the Assistant panel with the prompt already typed (and, in the editor, your current draft attached as YAML). Nothing is sent until you press send.

**See example values.** The **fx** picker and `{{` completion show an example next to each variable, and the picker names where they come from: *from last run at ...* for the latest run, *from run at ...* for a run you picked as example data (secret-looking values are shown as `[redacted]`), or *made-up values, not real data* for a new automation or the **Made-up example** choice.

**Test one step.** Open a step and use **Test this step** below its settings. It runs as the automation's service account against fake data you can edit (the trigger payload and earlier step outputs, pre-filled from the example data). Picking other example data replaces your edits with the new values. **Preview inputs** shows exactly what the step would receive and runs nothing. **Dry run** simulates the step: it checks the target exists and that the service account may act on it, then shows a summary and the exact request, payload or before/after change the step would use. Nothing is written or sent, no external service is contacted, and secrets are hidden. Every step supports it except the script steps (**Run shell command** and **Run script**), which have their own test panel; the button is disabled for a step that cannot be simulated. **Run for real...** first shows the rendered inputs and asks you to confirm, because the step has real side effects. When a step returns something else than its plugin promises, the panel shows the output and every issue: a real run would fail the step with the same error. The test never records a result. Save the automation first: the test needs its service account.

Testing a step needs the right to change the automation. A dry run and a real run also ask for what saving the same step would ask for: you could choose the service account yourself, and you may use the step's secrets. A preview does not.

Steps with a dry run: Log message, Notify user, AI analysis (the model is not called), Update system metadata, Create / Resolve / Update status / Add update on an incident, Schedule / Update / Add update / Set system / Clear system maintenance, Send notification, Add / Remove dependency, Run now / Enable / Disable a health-check assignment, Send webhook, Post to Teams or Webex, and the Jira steps (create issue, transition, comment, search). Jira dry runs cannot check what only Jira knows (for example whether a transition is available on an issue), and the dry run says so.

**Test.**

- **Run now** on a saved automation starts a real run as if something had just happened. Choose what happened when there are several triggers, then **Which system is this about?** and the other values of the event. They start with the values of the trigger's most recent run. **Advanced: write the whole event** shows the same event as JSON. You can also test by causing the real event, for example a test ticket in Jira.
- The **Playground** tab of the Automations page evaluates a template or condition against sample JSON, so you can try `{{ }}` templates and filters without running anything.

**Debug.** The **Automations** list shows each automation's **Last run** (status and when), so a failing one stands out. **Runs** on an automation lists its runs, each labeled with its trigger and what it was about (*Jira issue lifecycle · OPS-42 · closed*). The **Runs** tab of the Automations page (`/automations/runs`) lists every automation's runs in one place, filterable by outcome, so you can find all failed runs at once. It shows the runs of the automations you may see. A run's page shows:

- a **What happened** panel: the run in plain words, with the trigger that fired, whether its filter matched (with the actual values), which condition stopped the run (part by part for structured conditions), and for each failed step the reason and a suggested fix. **Ask the assistant** opens the assistant with the run as context, and **Check this event** re-checks the run's event against the automation's triggers,
- the trigger payload it started with,
- every step by name and position (*Resolve incident · Step 1 › branch 3 › step 1*) with its status, attempts, and error message,
- the results it created.

**Debug from a past run.** On a run's page, **Edit automation** opens the automation's editor with that run selected as **Example data**, so the filter test, **Test this step**, the script test panel and the example values all use the data that run saw. Change a step, test it against the run, and save when it works. The button is shown only if you may edit the automation. The address carries the example data (`/automations/<automationId>?exampleRun=<runId>`, or `?exampleRun=schema` for the schema example, and nothing for the latest run). It follows the picker as you change it, so you can share or reload the editor and keep the same example data.

**It did not fire.** On an automation, **Check an event** tests an event against its triggers and conditions without running anything. It uses the automation's most recent real event (or an example built from the trigger's schema if it never ran), and you can paste another payload. It says which trigger accepts or rejects the event, and for a filter or condition that does not match, which part fails and the value the event actually had. Dwell (`for`) and count windows depend on history, so they are named but not simulated. For an outcome trigger it lists the outcome steps first: whether the system is in the target and why, whether the outcome started to hold with the event, and for **First** / **All** how many targeted systems hold, with a row per system. **Check as a member** picks one system the trigger's target matches and checks the event the outcome would see for it, built from that system's current state and its last change.

Structured conditions are explained part by part, in both **Check an event** and a run's **What happened** panel. An **all** / **any** / **not** group shows how many of its parts hold, with the parts indented beneath it, and every part shows its actual and expected value:

- a **numeric** part shows the number it read and the range it needed (*above 500 and below 800*),
- a **time** part shows the weekday and local time it used, the timezone, and which clock: the time the event happened for a recorded event, the current time for a pasted or example payload, and the time the step ran for a condition step,
- a **system state** part shows the system's status and how long it has held it, against the status and duration it needed, and says where that health came from. A condition step that stops a run records exactly the values it read (the health of the systems it checks and the variables and step outputs it reads, skipping parts it never reached) and the moment it checked, so its explanation shows them as the step saw them, even after the run finished. Values under secret-looking names (token, password, API key, ...) are recorded as `[redacted]`; if that makes the condition hold on re-check, the explanation says so. For older runs without recorded values, a run that is still running or waiting is explained from its saved state, and a finished one from live health, read the same way a run reads it at start (the trigger's system plus `uses_state`); the part then says the run may have seen a different value. **Check an event** reads live health at the time of the check.

```yaml
conditions:
  - or:
      - numeric_state: { value: "trigger.payload.count", above: 10 }
      - time: { after: "22:00", before: "06:00", timezone: "Europe/Berlin" }
```

For this condition, an event with `count: 4` at 15:30 Berlin time shows *At least one of these must hold* failing with *0 of 2 hold*, the numeric part with actual `4` and expected *above 10*, and the time part with actual *Tue 15:30 (Europe/Berlin)*.

A template's placeholders (`REPLACE_...`) and other problems are listed in the save bar as plain sentences, for example *Step 1: Project key: Replace the template placeholder REPLACE_PROJECT with a real value.*

When a step failed, its error is shown inline. A missing permission names the access rule the service account needs.

Automations can also be declared in Git as an `Automation` entity kind. A Git-managed automation is read-only in the editor. When a file uses an outdated shape (for example a removed trigger or a renamed artifact reference), the import upgrades it before storing it and the sync shows a warning on the entity telling you what to change in your repository. See the [GitOps entity kinds reference](/checkstack/user-guide/reference/gitops-kinds/).

## Worked examples

- [Build your first automation](/checkstack/user-guide/guides/build-your-first-automation/): the first example on this page, click by click.
- [React to Jira issues](/checkstack/user-guide/guides/react-to-jira-issues/): mirror each Jira ticket as an incident that opens, updates, and resolves with the ticket.
- [Build auto-incident automations](/checkstack/user-guide/guides/customise-auto-incident/): stays-down and flapping recipes.

## Where to go next

- **Triggers from health.** Read [Health checks](/checkstack/user-guide/concepts/health-checks/) and [SLOs](/checkstack/user-guide/concepts/slo/) for common trigger sources.
- **Where actions land.** See [Integrations](/checkstack/user-guide/concepts/integrations/) and [Notifications](/checkstack/user-guide/concepts/notifications/).
- **Run as.** See [API keys and service accounts](/checkstack/user-guide/reference/api-keys/).
- **Every primitive in detail.** The [primitives reference](/checkstack/developer-guide/backend/automations/primitives/) documents each trigger, step, and condition shape.
