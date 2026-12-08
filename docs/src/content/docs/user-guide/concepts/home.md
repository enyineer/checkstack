---
title: Home
description: Home lists what needs attention right now, grouped by system and worst first, with Acknowledge, Snooze, your tasks and a dashboard view.
---

Home (`/`) answers one question: what needs attention right now? It collects every current problem you can see - failing health checks, breaching SLOs, anomalies, open incidents, maintenances, dependency problems, log, metric and trace spikes and failed automation runs - and groups them by system, worst first. Systems that are fine fold into a single line at the bottom.

## Reading the list

Each system with a problem gets one card:

- The card header shows the system's status glyph and name, the state ("Down for 34 min") and the owning team. A coloured rule along the top repeats the worst status.
- Each row is one issue: its kind (Check, Incident, SLO, Anomaly, Log pattern, ...), its title, how much is folded into it and how long it has been going on.
- **Folded counts** keep the list short. While a system has an open incident, its failing checks fold into the incident row ("3 checks · 18 alerts"). A system whose only problem is that it depends on another failing system is listed under that system ("Also affects 2 downstream systems") instead of as its own card, and its own rows say "downstream of checkout-api".
- During maintenance, check failures of that system stay visible but dimmed and marked "expected during maintenance".
- The main action opens the system's incident when there is one (**Open incident**), otherwise the system page (**Open system**).

Under the cards, a line like "38 systems in My teams are up" counts the healthy systems in your scope. When nothing needs attention, Home says **All systems healthy**. If a source could not be checked (you lack access to it, or it failed to load), Home says so instead of claiming everything is fine.

## Scope and environment

Use the switch in the page header to choose whose systems you see:

| Scope | Shows |
| --- | --- |
| **Starred** | The systems you starred in the sidebar. Star a system from the **Star** button at the end of its breadcrumb row. |
| **My teams** | Systems owned or edited by one of your teams. |
| **All** | Every system you can see. |

Without a choice, Home starts on **My teams** when your teams own systems, otherwise on **All**. Your choice is kept in the URL (`?scope=all`), so you can share it, and remembered in this browser for your next visit.

The **Environment** picker in the top bar applies too: with an environment selected, Home shows only that environment's issues (and issues that belong to no environment).

## Acknowledge and snooze

- **Acknowledge** tells everyone that someone is on it: the card shows "Acknowledged by Nico · 12m ago" and moves below the unacknowledged ones. It is shared and it does not silence any notification. It clears itself when the system recovers or gets worse (a new kind of problem or a higher severity). Only people who can manage the system see the button.
- **Snooze** hides a system from your own Home and badge for 1 hour, 4 hours, 24 hours or until tomorrow at 9:00. Nobody else's Home changes. A snoozed system comes back early if it gets worse. Home tells you how many systems you snoozed and lets you show them again.

## Your tasks

Above the cards, Home shows a short list of things waiting for you: a maintenance on your systems that starts within a day, an open incident nobody has updated for an hour, or an automation run that failed. The list is hidden when there is nothing to do.

## The badge and the tab icon

The **Home** entry in the sidebar shows how many systems in your scope have problems nobody has acknowledged yet, with the worst status as its glyph. The browser tab icon follows the same worst status, so you notice a problem even when Checkstack is in a background tab.

## Live updates

Home updates by itself when a problem starts, ends, or is acknowledged, and re-checks every minute as a safety net.

## Switch to your dashboard

Home has a second view: your configurable home dashboard. Use the **Triage | Dashboard** switch in the header, or open `/?view=dashboard`. Your choice is remembered in this browser. See [your home dashboard](/checkstack/user-guide/concepts/system-dashboards/#your-home-dashboard) for how to customize it.

## For agents

The same list is available to the AI assistant and MCP clients as the `system.issues` tool, and acknowledge and snooze as tools of their own, with the same permissions.

```json
{ "tool": "system.issues", "input": { "scope": "teams" } }
```
