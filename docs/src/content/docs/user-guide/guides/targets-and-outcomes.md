---
title: "Targets and outcomes"
description: "Start an automation when something happens to a set of systems, choose each, first or all, and check this run's system with outcome conditions."
---

An outcome trigger starts an automation when something happens to the systems you care about, for example "any system in group Payments becomes unhealthy for 5 minutes". You pick the outcome, a target (the systems it is about) and a behavior. You do not write a filter expression. This guide shows how targets resolve, how each behavior fires, how to add outcome conditions, and how to find out why an automation did or did not fire.

## Build an outcome trigger

1. Open **Automations** and create an automation.
2. Under **When**, pick an outcome such as **System becomes unhealthy**.
3. Choose the target: systems, groups, environments or teams. The editor shows how many systems the target matches and how many are hidden from you.
4. Choose the behavior and, optionally, a **for** duration so a short blip does not fire.
5. Add actions and save.

The same automation in YAML (GitOps or the YAML tab):

```yaml
name: Page on payments outage
triggers:
  - event: healthcheck.system_becomes_unhealthy
    target:
      groups: [grp_payments]
      environments: [env_production]
      exclude:
        systems: [sys_legacy_batch]
    behavior: each
    for: { minutes: 5 }
conditions:
  - not:
      outcome:
        id: maintenance.maintenance_starts
        target:
          subject: true
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "{{ trigger.payload.systemId }} is unhealthy"
      severity: major
      systemIds: ["{{ trigger.payload.systemId }}"]
```

Ids are the ids the target picker stores. You never need to type them in the editor.

## How a target resolves

- **Systems, groups and teams** add up: a system matches when it is listed, is in a listed group, or a listed team holds a grant on it.
- **Environments** are a scope, not a list. Alone, they select every system linked to those environments. Together with systems, groups or teams, they narrow that selection to those environments. For outcomes that have a per-environment state (such as health), only the slices in those environments count.
- **Exclude** removes systems, groups, teams or environment slices after everything else.
- Membership is live. A system added to a group, or a team grant that changes, is picked up without editing the automation. Waiting steps on an outcome condition are re-checked when membership changes.

> [!IMPORTANT]
> A target is evaluated as the automation's run-as service account. Systems it cannot read never count, even if you can see them. When you save, every id in a target must be one you can read; an id you cannot read or that does not exist is rejected with its path. An id that was deleted after the automation was saved does not block a later edit.

## Choose a behavior

| Behavior | Fires | The run is about |
| --- | --- | --- |
| `each` (default) | For every member whose outcome starts to hold | That member |
| `first` | Once, when the first member starts to hold | The target as a whole |
| `all` | Once, when every member holds | The target as a whole |

`first` and `all` fire once and re-arm when they stop being met. They work only for outcomes that keep a state and can list their members.

> [!WARNING]
> `all` over a large or changing group rarely fires: one member that never holds keeps it from firing. Validation warns about this, about a target that matches no systems and about targets above 500 members.

## Add outcome conditions

An outcome condition checks a state, such as **System is in maintenance**, over a target when the automation runs. It passes when the state holds for any member (`match: any`, the default) or every member (`match: all`). Wrap it in `not` to suppress noise, as in the example above. Conditions over outcomes that know since when they hold may take a `for`.

## Check this run's system

Most conditions are about the system the run is about, not a fixed list. Pick **This run's system**, the first choice in a condition's target picker, and the condition reads "This run's system is in maintenance". In YAML it is `target: { subject: true }`. Prefer it over hard-coded systems: in the example above, a maintenance window on one payments system skips only that system's runs, never a run for a neighbor in the same group.

Every run has a subject, the set of systems it is about:

- An outcome trigger makes the run about the member it fired for (the systems an incident or maintenance window affects, for outcomes about those).
- A trigger whose event names a system makes the run about that system. The trigger list in the editor and `automation.listCapabilities` show this as `providesSubject: one`, `many` or `none`.
- A **Set this run's system** step (`set_subject`) sets it later in the run, for example after a Jira-triggered run opens an incident:

```yaml
triggers:
  - event: integration-jira.issue_created
    config: { connectionId: "<connection id>", projectKey: OPS }
actions:
  - id: mirror
    action: incident.create
    config:
      title: "{{ trigger.payload.summary }}"
      severity: major
      systemIds: ["<system id>"]
  - set_subject:
      from: "{{ artifacts.mirror.incident }}"
  - condition:
      not:
        outcome:
          id: maintenance.maintenance_starts
          target: { subject: true }
          ifNoSubject: stop
```

`from` names an earlier step's output; the systems its type marks as system references become the run's systems. Use `systems: [...]` (templates allowed) for a list of ids, and `mode: add` to keep the current systems too.

A subject target combines with **Environments** (a scope) and **Exclude**, not with systems, groups or teams. Triggers cannot use it: the trigger decides what the run is about. When a run is about several systems, `match: any` (the default) passes when any of them holds and `match: all` when all of them do; the editor then says "any of this run's systems" or "all of this run's systems". Templates read the subject as `subject.systems` and `subject.system` (the first one).

### When the run has no system

A run whose trigger is not about a system has an empty subject. A condition on this run's system then never passes silently; set **If the run has no system** (`ifNoSubject`):

| Setting | The condition |
| --- | --- |
| `fail` (default) | Is false. Inside `not`, the `not` is true. |
| `pass` | Is true. |
| `stop` | Stops the run there, without an error. As a top-level condition, the run does not start. |

A `wait_until` on such a condition keeps waiting until a `set_subject` step gives the run a system. **Explain run** shows "This run has no system". When no trigger of the automation provides a subject and no `set_subject` step runs before the condition, saving warns you, and the editor shows **This run's system** disabled with the reason.

## Start from a template

The templates on the **Templates** tab of the Automations page are built on outcomes: for example *Open an incident when a system stays down* (System becomes unhealthy, for 10 minutes), *Warn me when an SLO has little downtime left* (SLO has less than 25% downtime left) and *Re-check a system when its maintenance ends or its incident is resolved* (Maintenance ends, Incident resolved). Each target starts as a placeholder such as `REPLACE_GROUP`; pick the systems in the target picker before you save. The editor blocks **Save** until every placeholder is replaced.

## Find out why it fired or not

- **Check event** on the automation walks each outcome trigger step by step: target, outcome edge, behavior, filter and conditions. It names the reason a member is in the target ("In group Payments") or is not ("Excluded by exclude.systems"), shows the before and after state, and for `first` / `all` shows how many members hold and whether the latch is armed. Pick a member to build a realistic change from its current state and last recorded transition.
- **Explain run** shows the same steps for a run that happened.

The assistant can do all of this too: it lists outcomes with `automation.listCapabilities`, previews a target with `automation.previewTarget` (with an example run, a subject target previews that run's systems) and proposes the automation for you to confirm.
