---
title: Problem kinds
description: Every kind of problem Checkstack raises, with what opens and closes it, its recovery time, who can see it and who hears about it.
---

Each feature that detects trouble reports it as [problems](/checkstack/user-guide/concepts/problems/) of its own kind. This page lists every kind: what one problem is about (its key), what opens and closes it, its default recovery time, who can see it and who is notified without following anything.

## How to read the table

- **One problem per** is the key: two situations with a different key are two problems; the same key continues one problem.
- **Recovery** is the default recovery time R. A problem closes after it stayed healthy for R. "Quiet" kinds have no "it is fine again" signal and close after R without a new failure.
- **Who can see it** is the read access a person needs. A problem you cannot see is never listed, counted or linked for you.
- **Told without a follow**: for admin-only kinds, everyone who holds the read rule is notified even without following anything (a mute still wins). Everyone else hears about a problem by following the system, stream or object it is about.

## Monitoring kinds

| Kind | One problem per | Opens / closes | Recovery | Who can see it |
| --- | --- | --- | --- | --- |
| Metric anomaly (`anomaly.metric-anomaly`) | System, environment, health check, metric and anomaly kind | Opens when an anomaly is confirmed, closes when it resolves; ignoring it closes the problem, stop ignoring reopens it | 10 min | The anomaly feed rule AND read access to the system |
| SLO missed (`slo.breach`) | Objective | Opens when the allowed downtime is used up, closes when some is left again | 1 h | Read access to the objective |
| Satellite offline (`satellite.offline`) | Satellite | Opens when heartbeats stop, closes when it connects again | 2 min | Satellite read rule (told without a follow) |
| Log error spike (`logstream.error-spike`) | Log stream and environment | Opens on an error spike; quiet | 15 min | Read access to the log stream |
| Trace error spike (`tracestream.error-spike`) | Trace stream and environment | Opens on an error spike; quiet | 15 min | Read access to the trace stream |
| Metric scrape failing (`metricstream.scrape-failing`) | Metric stream, source and environment | Opens when a scrape fails, closes on the next successful scrape | 5 min | Read access to the metric stream |

Health check problems are described on the [health checks](/checkstack/user-guide/concepts/health-checks/) page.

## Platform kinds

These are about Checkstack itself. Only administrators (holders of the rule) can see them, and they are told without a follow.

| Kind | One problem per | Opens / closes | Recovery | Who can see it |
| --- | --- | --- | --- | --- |
| Telemetry source failing (`telemetry.source-failing`) | Telemetry source | Opens at the third failed pull in a row, closes on a successful pull | 5 min, or the pull interval when longer | Telemetry source read |
| GitOps sync failing (`gitops.sync-failing`) | GitOps provider | Opens when a sync fails, closes on a successful sync | 15 min, or the sync interval when longer | GitOps provider read |
| Phone calls are not working (`voice.provider-down`) | Phone provider | Opens when the provider cannot place calls (unreachable, sign-in rejected, account or settings broken, no voice), never because of the person called; closes when a check or a call reaches it again | 0 (closes at once) | Phone provider manage (never told by phone) |
| Too many waiting jobs (`queue.lag`) | The platform (one problem) | Checked every minute: opens when more jobs wait than the warning number (critical above the critical number), closes below it | 5 min | Queue settings read |
| Script package vulnerability (`script-packages.vulnerability`) | Package and advisory | Opens when a security check finds the advisory, closes when a check no longer finds it | 0 (closes at once) | Script packages manage |
| Webhook deliveries failing (`integration-webhook.delivery-failing`) | Webhook endpoint (scheme, host and port; never the path or query) | Opens after three failed deliveries in a row, closes after a successful delivery | 5 min | Integrations manage |

## Automation kinds

| Kind | One problem per | Opens / closes | Recovery | Who can see it |
| --- | --- | --- | --- | --- |
| Automation failing (`automation.run-failing`) | Automation | Opens when a run fails, closes at the next successful run. Canceled and skipped runs change nothing | 0 (closes at once) | Read access to the automation. Automation managers are told without a follow |
| Automation needs attention (`automation.definition-broken`) | Automation | Opens when a stored automation refers to something that no longer exists (a field a trigger does not have, a removed trigger or action), so it cannot run as written. Checked after every save and when the server starts. Closes when the automation is fixed | 0 (closes at once) | Read access to the automation. The automations list and the automation's own page show the same reasons |
| Automation problem (`automation.problem`) | Automation, key, system and environment | Opened by an **Open problem** step, closed by a **Close problem** step | The step's `recoveryMinutes` (default 0) | Read access to the automation |

See [Open problems from automations](/checkstack/user-guide/guides/open-problems-from-automations/) for the two steps.

## Deleting the subject

Deleting what a problem is about deletes its problems: a system, a health check (also when you only remove it from a system), a satellite, an objective, a stream, a telemetry source, a GitOps provider or an automation. The problem of a phone provider closes when the provider is replaced or deactivated.

## Find the kinds on your server

Plugins can add kinds. The list on your instance is in the filter of the **Problems** page, and an AI assistant can read it with the `problems.listProblemKinds` tool:

```bash
curl -s -H "Authorization: Bearer $CHECKSTACK_TOKEN" \
  "$CHECKSTACK_URL/rest/problems/v1/listProblemKinds"
```
