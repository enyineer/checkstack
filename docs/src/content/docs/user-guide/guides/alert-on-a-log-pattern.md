---
title: Alert when a log pattern appears
description: Create a health check that turns unhealthy when a log pattern shows up, straight from Logs, metrics and traces or a stream's Patterns tab.
---

A log alert in Checkstack is a [health check](/checkstack/user-guide/concepts/health-checks/) that counts one [log pattern](/checkstack/user-guide/concepts/log-streams/) over a window. This guide creates that check from the pattern itself, so you do not have to build it by hand. It assumes logs already flow into a [log stream](/checkstack/user-guide/guides/ship-logs/) and you can manage at least one system.

## Create the alert from a pattern

1. Open **Explore > Logs, metrics and traces** and choose the **Logs** tab, or open a log stream and choose its **Patterns** tab.
2. Find the pattern. On the **Logs** tab, either use the alert action in the **Top patterns** table or click the pattern and use **Alert when this pattern appears** in the **Linked to the selected pattern** panel. On the Patterns tab, choose **Alert when it appears** on the row.
3. In the dialog, check the suggested **Alert at this many lines** and **Within (minutes)**. Error and fatal patterns start at 1 line in 5 minutes, warnings at 5 and chattier levels at 10.
4. Pick the **System** the alert belongs to. Systems the stream is linked to are listed first, and you only see systems you can manage.
5. Choose **Review alert**. Checkstack validates the check against the live health-check registries without saving anything and shows what it would create.
6. Choose **Create alert**. The dialog links to the new health check.

The alert actions only appear when you may create health checks and manage at least one system. A pattern gets one alert: when it already has one, the dialog shows and links to it instead of the form, and the panel lists the alerts that watch the selected pattern. Checkstack also refuses to create a second one, even when two people create it at the same moment, and editing a check cannot make it watch a pattern that already has an alert. The same holds for the assistant.

## What gets created

The alert is a **Log stream** health check with a **Pattern occurrence** collector, assigned to the system and started immediately. The check runs once per window and asserts that the pattern did not reach your threshold, because an assertion describes the healthy state:

```json
{
  "name": "Log alert: Connection to <*> refused (api)",
  "strategyId": "logstream.logstream",
  "config": { "streamId": "<stream id>" },
  "intervalSeconds": 300,
  "collectors": [
    {
      "id": "<generated>",
      "collectorId": "logstream.pattern-occurrence",
      "config": { "patternId": "<pattern id>", "windowSeconds": 300 },
      "assertions": [
        { "field": "occurrenceCount", "operator": "equals", "value": 0 }
      ]
    }
  ]
}
```

A threshold of 1 asserts `occurrenceCount equals 0`; a higher threshold N asserts `occurrenceCount lessThan N`. From there the alert behaves like any health check: the system turns unhealthy, notifications and automations fire, and you can tune thresholds, notification policy and the interval in the health-check editor.

## The same thing from the AI assistant

The assistant and MCP clients build the same check with the `logstream.log-pattern-alerts` guidance: `logstream.listPatterns` finds the pattern, `logstream.listPatternAlerts` shows whether it already has an alert (or `logstream.maskLine`, `logstream.testPattern` and `logstream.createPattern` define one that has not happened yet) and `healthcheck.propose` validates and proposes the check for you to confirm.

> [!TIP]
> To alert on a message that has never occurred, first define the pattern on the stream's **Patterns** tab with **New pattern**. It then appears in the tables and can be alerted on like any other.
