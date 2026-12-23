---
title: Open problems from automations
description: Use the Open problem and Close problem steps to track trouble an automation detects as a problem with a lifecycle, a permalink and notifications.
---

Checkstack already raises problems for failing health checks, anomalies, breached SLOs and more. When an automation detects trouble nothing else reports (a slow response that still passes its check, a business metric, the result of a script), the **Open problem** and **Close problem** steps turn it into a [problem](/checkstack/user-guide/concepts/problems/) with the same lifecycle: one thread from start to end, a permalink page, flap handling and notifications to the people who follow it.

## Before you start

- You can create or edit automations.
- You know [how to build an automation](/checkstack/user-guide/guides/build-your-first-automation/).

## Open and close a problem

This automation opens a problem when a health check reports a response time above 800 ms for 10 minutes and closes it when the response time is back below 500 ms:

```yaml
name: Track slow responses as problems
triggers:
  - id: slow
    event: automation.numeric_state
    config: { field: latencyMs, above: 800 }
    for: { minutes: 10 }
  - id: fast
    event: automation.numeric_state
    config: { field: latencyMs, below: 500 }
actions:
  - choose:
      - when: "trigger.id == 'slow'"
        sequence:
          - id: open_problem
            action: automation.open_problem
            config:
              title: "Responses are slow"
              severity: warning
              key: slow-responses
              systemId: "{{ trigger.payload.systemId }}"
              facts:
                latencyMs: "{{ trigger.payload.value }}"
      - when: "trigger.id == 'fast'"
        sequence:
          - id: close_problem
            action: automation.close_problem
            config:
              key: slow-responses
              systemId: "{{ trigger.payload.systemId }}"
              recoveryMinutes: 5
```

1. Add an **Open problem** step. Only **Title** is required; **Severity** defaults to error.
2. Set **System** to the system it is about. The problem then shows on that system's page and reaches the system's followers. Set **Environment** only together with a system.
3. Add what you know as **Facts** (names and values, at most 50). The problem page shows the facts at open next to the latest ones.
4. Add a **Close problem** step with the same key, system and environment.
5. Save. Use **Test step** to see the dry run: it says which problem would open or close and rejects an invalid step with every issue at once.

## How the key works

One automation keeps one problem per key. Leave **Key** empty and it is derived from the system and environment (`system:<id>` or `system:<id>:<environment>`), or `default` without a system. So a later run, even from another trigger, closes the same problem as long as it names the same system and environment.

Set an explicit key, such as `slow-responses`, when one automation tracks several things about the same system. Use the same key in both steps.

| Step | What happens |
| --- | --- |
| Open problem, nothing open | Opens a new problem and notifies. |
| Open problem, already open | Updates the title, severity and facts. A higher severity sends one "escalated" message. |
| Open problem soon after it closed | Reopens the same problem as flapping. |
| Close problem | Closes after `recoveryMinutes` (default 0: at once). An Open problem step in that time continues the problem silently. |
| Close problem, nothing open | Succeeds and changes nothing. |

## Use the problem in later steps

Both steps produce a **problem** artifact, read as `artifacts.<step id>.problem`, with `problemId`, `href` (the permalink path), `state` and `key`. Link to it from a later step, for example in an incident or a chat message:

```yaml partial
- id: notify
  action: automation.notify_user
  config:
    userId: "REPLACE_USER"
    title: "Problem opened"
    body: "See {{ artifacts.open_problem.problem.href }}"
```

## Who sees it and who hears about it

Anyone who can read the automation can see its problems. A problem with a system is also listed on that system's page for those readers. People who follow the system (or the automation) are notified, following the same rules as every other problem.

A failing automation raises a problem too: **Automation failing** opens when a run fails and closes at the next successful run. Automation managers hear about it without following anything. See [Problem kinds](/checkstack/user-guide/reference/problem-kinds/).

## Start from a template

The **Open a problem while an SLO has little downtime left** template (Automations > Templates) opens a warning problem when an objective drops below 25% of its error budget and closes it once the budget recovers. It shows the open, wait and close pattern in one run.
