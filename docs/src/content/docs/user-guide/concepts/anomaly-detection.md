---
title: Anomaly detection
description: Surfaces numeric metrics that drift outside their expected range based on recent history, as a separate signal from a system's health state.
---

Anomaly detection watches the numeric metrics inside a [health check](/checkstack/user-guide/concepts/health-checks/) result (latency, error rate, queue depth, and so on) and flags readings that drift outside their expected range based on recent history. It catches "this is weird, look at it" before a metric crosses a hard failure threshold. Anomalies are a separate signal from health state: a system can be perfectly healthy and still have an active anomaly.

## What counts as an anomaly

Checkstack learns a baseline for each monitored metric from its recent history (a rolling mean and spread) and looks for two kinds of deviation:

- **Spikes** are sudden jumps or drops, checked on every run. A reading far outside the normal band (a few standard deviations, tuned by sensitivity) is flagged.
- **Drift** is a slow trend that a single reading would not reveal, such as a memory leak or gradually rising latency. It is checked periodically by looking at the slope of recent samples.

> [!NOTE]
> Anomaly detection only runs on metrics a strategy has marked as eligible. You will see an Anomaly detection card on a health check's configuration page when its result exposes metrics that support it.

## It does not change health state

An anomaly never flips a system to unhealthy. Health state and anomalies are deliberately independent signals:

- A **health check** answers "is this up or down?" using its state thresholds.
- An **anomaly** answers "is this metric behaving unusually?" against its own learned baseline.

Anomalies surface on the system page's **Anomalies** tab, on [Home](/checkstack/user-guide/concepts/home/) and in the assistant's "what is wrong?" view, but a system with an anomaly and all-passing checks still reads as healthy.

## Anomalies are tracked per environment

When a check runs in several [environments](/checkstack/user-guide/concepts/health-checks/) (for example staging and production), each environment learns its own baseline and its anomalies are tracked separately. An unusual reading in production opens a production anomaly that does not affect staging, and vice versa. On the system page an environment label appears next to any anomaly that belongs to a specific environment, so two environments of the same metric read as two distinct entries. Checks that do not fan out into environments behave exactly as before.

## How a reading becomes an alert

Detection is debounced so a single odd sample does not page anyone:

1. **Learning.** When a metric is new, Checkstack first collects enough samples to form a baseline. Until then the field shows as "Learning" and nothing fires.
2. **Suspicious.** A deviating reading is marked suspicious, not yet an anomaly. It is only a possible anomaly: Home counts the systems that have one but does not list it as a problem, and nobody is notified.
3. **Confirmed.** Only after the deviation persists for a confirmation window (a few consecutive readings) does it become a confirmed anomaly and notify.
4. **Recovered.** When the metric returns to normal, or settles at a new stable level, the anomaly recovers and emits a recovery notification.

## Tuning and muting

Anomaly detection is configured per health-check field, with template-level defaults you can override per system assignment. The main knobs:

- **Sensitivity** sets how far a reading may stray from normal before it counts, as a level from **Very high** (narrowest band, most alerts) through **Normal** to **Minimal** (widest band, fewest alerts). Pick a lower level to quiet a noisy field.
- **Minimum absolute change** and **Minimum relative change** (advanced) ignore deviations smaller than a fixed amount in the field's unit or a percentage of the baseline.
- **Confirmation window** sets how many consecutive deviating readings are required before alerting.
- **Baseline window** sets how much history defines "normal".
- **Drift** can be enabled or disabled, and its threshold tuned, independently of spikes.

When an anomaly is noisy or expected, you can quiet it without retuning:

- **Mute notifications** silences alerts for a field or for a whole system while leaving the anomaly visible. A mute is per user.
- **Suppress** hides a single confirmed anomaly from the active feed until the metric moves meaningfully away from the suppressed value again.

## The Anomalies page

**Monitors > Anomalies** (`/anomalies`) has two tabs:

- **Detected** lists anomalies newest first. Switch between **Open** (confirmed or suspicious, not suppressed), **Early signals** (only the suspicious, unconfirmed readings that Home counts), **Suppressed** and **History** (everything in the time range picked in the top bar). Each row shows the system, the check, the field, how far the reading deviated and since when. You can suppress or unsuppress an anomaly from its row when you hold the **Suppress anomalies** capability (the Responder role and above, or a team owning the system) and can see the system. Add `?system=<id>` to list one system's anomalies; the system page's **Anomalies** tab links here with it set (**All anomalies**).
- **Rules** lists the detection settings per health check: whether a check has its own template, whether detection is on, a summary of the settings and the systems that override them. **Edit settings** opens the health check editor, where **Anomaly defaults** (under **More**) holds the check's settings for every system and each system's settings sheet holds its **Anomaly exceptions**. Both save with the editor's **Save**.

The **Monitors** landing page shows how many anomalies are open.

## Who can act on anomalies

Anomalies belong to a system, so a team's role on the system decides. A Viewer sees them, and a Responder (or higher) can suppress and unsuppress them and acknowledge the system's issues in triage. Changing detection settings follows the health check: it needs the Editor role on every system the check is assigned to. Anomalies of a **Private** system are hidden from callers without a team role on it. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Notifications and the assistant

Each confirmed anomaly is a "Metric anomaly" [problem](/checkstack/user-guide/concepts/problems/): it notifies at warning importance when it is confirmed and once more when it recovers (after 10 minutes back in range; an anomaly that keeps returning sends one "flapping" message). Suppressing an anomaly closes its problem. Messages go to everyone who follows the system for anomaly detection (or uses **Follow anomaly detection** on the **Anomalies** page) through your configured [notification](/checkstack/user-guide/concepts/notifications/) channels (subject to any mutes). The assistant can list anomalies, filtered by system, state, or kind, when you ask what is behaving unusually.

Anomaly settings can also be declared in Git so detection tuning travels with the rest of your configuration. See the [GitOps entity kinds reference](/checkstack/user-guide/reference/gitops-kinds/).

## Where to go next

- **The metrics it watches.** Read [Health checks](/checkstack/user-guide/concepts/health-checks/) for where these numeric results come from.
- **Who gets alerted.** See [Notifications](/checkstack/user-guide/concepts/notifications/).
- **Act on an anomaly.** Use [Automations](/checkstack/user-guide/concepts/automations/) to react when one is confirmed.
