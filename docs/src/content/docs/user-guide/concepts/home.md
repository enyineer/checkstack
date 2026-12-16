---
title: Home
description: Home lists what needs attention right now in one table, a row per system and worst first, with filters, Acknowledge, Snooze and a strip of your tasks.
---

Home (`/`, titled **Needs attention**) answers one question: what needs attention right now? It collects every current problem you can see - failing health checks, breaching SLOs, anomalies, open incidents, maintenances, dependency problems, log, metric and trace spikes and failed automation runs - and lists them in one table, a row per system, worst first. Systems that are fine fold into a single line at the bottom.

You see the list when your role has **View problems**, or when one of your teams has a role on at least one system. In the second case the list (and the system page header, the Systems list and the Home badge) covers only the systems your teams have a role on. The same applies to the strip of your tasks, the wall screen and snooze: with only a team role they cover the systems your teams have a role on.

## Reading the list

Above the table, a summary strip counts the systems in each health bucket, for example "3 critical · 0 degraded · 1 watch · 18 up". A system counts once, in the bucket of its worst problem: **critical** for a critical or failing problem, **degraded** for a warning, **watch** for a notice such as a minor incident.

- Click a count to show only the systems in that bucket. A line under the strip says how many rows the filter hides; click the count again or **Show all** to clear it.
- Click the **up** count to open the Systems list.

The table has one row per system with a problem, worst first:

| Column | Shows |
| --- | --- |
| **Status** | The status glyph and word (Down, Degraded, ...), or the severity for a system whose problems carry no status. |
| **System** | The system's name; click it to open the system. |
| **Problems** | Up to three problem titles, then "+N" for the rest. An incident starts with its reference, for example "INC-208 Elevated 5xx". "+2 downstream" means two other systems fail only because of this one. |
| **Since** | How long the oldest problem has been going on ("34m", "3h", "2d"). |
| **Owner** | The owning team, and "Acked by Nico" when someone acknowledged the system. |

Click a row, or the chevron at its end, to expand it in place. The expanded row shows:

- The actions: **Open incident** when the system has an open incident (otherwise **Open system**), **Acknowledge** and **Snooze**.
- "Also affects 2 downstream systems" when other systems depend on this one and have no problem of their own.
- Every issue: its kind (Check, Incident, SLO, Anomaly, Log pattern, ...), its title, how much is folded into it and how long it has been going on. A failing check shows how long it has been failing, taken from its run history.
- Who acknowledged or snoozed the system, and when.

When only one or two systems need attention, their rows start expanded. On a phone the rows become compact stacked cards that expand the same way.

**Folded counts** keep the table short. While a system has an open incident at least as bad as its failing checks, those checks fold into the incident ("3 checks · 18 alerts"). An incident never makes a down system look better: a Major incident reads Degraded, so a down check stays its own problem and the system stays Down, on Home, the Systems list and the system page alike. A system whose only problem is that it depends on another failing system is listed under that system instead of as its own row, and its own issues say "downstream of checkout-api". During maintenance, check failures of that system stay visible but dimmed and marked "expected during maintenance".

The line under the page title, like "3 systems need attention · 1 acknowledged · worst first", counts systems, not individual problems. It matches the Critical, Degraded and Watch counts above the table added together, and the Home badge counts the same systems minus the acknowledged ones.

Under the table, a line like "38 systems in My teams are up" counts the healthy systems in your scope. When nothing needs attention, Home says **All systems up**. On a fresh install with no systems yet, it says so and links to **Systems** to add the first one, instead of reporting an all-clear. If a source could not be checked (you lack access to it, or it failed to load), Home says so instead of claiming everything is fine.

## Open problems

Below the table, **Open problems** lists up to ten open, recovering or flapping [problems](/checkstack/user-guide/concepts/problems/) you can see in the selected environment, newest first, each linking to its problem page. It includes problems that are not about a system, such as queue lag, a failing GitOps sync or a failing webhook endpoint, which the table cannot show. **All problems** opens the full list.

If you cannot see the table (a guest, or a team member whose team looks after no system), Home is titled **Home** and shows only the open problems you can see. A guest also gets a card to sign in.

## Scope and environment

Use the switch in the page header to choose whose systems you see:

| Scope | Shows |
| --- | --- |
| **Starred** | The systems you starred in the sidebar. Star a system from the **Star** button at the end of its breadcrumb row. |
| **My teams** | Systems owned or edited by one of your teams. |
| **All** | Every system you can see. |

Without a choice, Home starts on **My teams** when your teams own systems, otherwise on **All**. Your choice is saved to your account, so Home opens on the same scope on every browser and device. It is also kept in the URL (`?scope=all`), so you can share it. Opening a link with a `?scope=` only changes that visit and does not replace your saved choice; use the switch to change what is saved. The first time you open Home after this was introduced, the choice your browser remembered before is imported once if you had saved nothing yet.

The **Environment** picker in the top bar applies too: with an environment selected, Home shows only that environment's issues (and issues that belong to no environment).

## Acknowledge and snooze

- **Acknowledge** tells everyone that someone is on it: the row shows "Acked by Nico" (the expanded row adds when) and moves below the unacknowledged ones. It is shared and it does not silence any notification. It clears itself when the system recovers or gets worse (a new kind of problem or a higher severity). Only people with the **Acknowledge problems** capability (the Responder role and above, or an owning team) who can see the system get the button.
- **Snooze** hides a system from your own Home and badge for 1 hour, 4 hours, 24 hours or until tomorrow at 9:00. Nobody else's Home changes. A snoozed system comes back early if it gets worse. Home tells you how many systems you snoozed and lets you show them again.

Expired snoozes and acknowledgements are cleaned up in the background every 15 minutes, and a deleted system takes its acknowledgement and snoozes with it.

## Your tasks

Above the table, Home shows a strip of things waiting for you, in the same scope as the list below (Starred, My teams or All):

- **Your follow-up**: a system you acknowledged, or one you snoozed that has not come back yet. It links to the system. It goes away as soon as the system recovers, you remove the acknowledgement or the snooze ends (a background sweep every 15 minutes is the backstop).
- **Maintenance in 2 h**: a maintenance you can manage that starts within a day, soonest first. This is the "needs action" entry.
- **Upcoming maintenance** ("Maintenance in 3 d"): the next windows within 7 days (at most 3) on systems you can see. Anyone who can read a system sees them, not only the people who manage the maintenance. A window already shown as "needs action" is not repeated.
- **Your on-call**: a system where you are a contact labelled "On-Call" (add contacts on a system's page). Home shows one entry per system. Checkstack stores no on-call schedule, so the entry says you are the on-call contact, not when your shift starts.
- Also an open incident nobody has updated for an hour, and an automation run that failed.

A task that links somewhere says what it opens, for example **Open the failed run** on a failed automation. The strip uses as many columns as it has tasks (up to three), so a single task spans the row.

The strip follows the Home scope and the top bar's **Environment**: with an environment selected, it only lists systems that exist in that environment (a system assigned to no environment counts everywhere). A maintenance window has no environment of its own, so it shows when one of its systems is in scope.

Checkstack has no "assigned to you" concept. Triage does not assign problems to people, so the strip has no assigned items; use **Acknowledge** to say you are on something and the follow-up entry keeps it in front of you.

The strip is hidden when there is nothing to do. Each row also names the system's owning team in the **Owner** column.

Announcements shown as a banner (placement **Banner only** or **Banner and Home**) appear once, in the banner at the top of every page. Home's own **Announcements** cards list only the **Home only** ones, so an announcement is never shown twice. A dashboard's Announcements widget still shows **Banner and Home** announcements.

## The badge and the tab icon

The **Home** entry in the sidebar shows how many systems in your saved scope and the selected environment have problems nobody has acknowledged yet, with the worst status as its glyph. The badge and the tab icon follow the scope you saved, not a `?scope=` link you opened, so they agree on every device. The browser tab icon follows the same worst status, so you notice a problem even when Checkstack is in a background tab.

## Live updates

Home updates by itself when a problem starts, ends, or is acknowledged, and re-checks every minute as a safety net.

## Pin dashboards below the list

Dashboards you pin show below the list on Home, so the charts you check every day sit right under what needs attention. See [system dashboards](/checkstack/user-guide/concepts/system-dashboards/) for how to pin one.

## Wall screen

Add `?kiosk` to Home's address (`/?kiosk`, or `/?kiosk&scope=teams`) to turn it into a wall screen for a TV. The sidebar and top bar disappear and the page switches to a dark theme without changing your saved theme. Press Esc to leave.

The wall shows:

- A header with the scope ("My teams"), a live clock and "Updated 12s ago". When the data stops refreshing for longer than two refresh intervals, the header says "Paused at 14:02" instead, so a frozen screen never looks current.
- A row of counts: how many systems are down, degraded, in maintenance, up and without data.
- One tile per system, problems first. Each tile shows the status glyph, the name, the state ("Down for 34 min", "Down for 34 min · INC-208", "Maintenance in 2h", "Downstream of checkout-api") and a heartbeat strip of the last 6 hours in 10-minute buckets. Maintenance windows are hatched in the strip.

The wall refreshes every 30 seconds (or at the interval set in the global scope) and keeps refreshing while the tab is in the background. It shows at most 200 systems; a larger scope shows the 200 that need attention most.

If your session expires, the wall says **Session expired** instead of showing stale data. For a screen that should not stay signed in, use a wall link.

## Wall links

This page covers Home links. For dashboard links, the environment picker and the details of what a wall hides, see [Wall links for TVs and dashboards](/checkstack/user-guide/guides/wall-links/).

A wall link is a read-only address that shows Home's wall screen for chosen systems **without signing in**, for a lobby or team TV. Manage them under **Settings > Organization > Wall links** (you need the "Create and revoke wall links" permission).

1. Click **New wall link**.
2. Give the link a name, for example the screen it runs on.
3. Choose what it shows: a list of **systems** you can see, or the systems owned by one or more of **your teams** (this list follows the teams as their systems change). The system picker searches by name and pages through all of your systems, 25 at a time, so a large catalog is fully reachable.
4. Optionally set an expiry (7 to 365 days). Without one, the link works until it is revoked.
5. Copy the link. It is shown only once.

A link looks like this; the part after `#` is the secret and never reaches server logs:

```text
https://checkstack.example.com/triage/wall#ckwall_2f6c...
```

What a wall link can and cannot do:

- It shows only system names, statuses, durations, counts and heartbeat strips. It never shows issue titles, incident text, check names, team names or ids.
- Its systems are fixed when you create it. You can only include systems you can see yourself. The link keeps following **your** access: if you lose access to some of the systems, the link stops showing them, and when nothing is left it is revoked.
- It is read-only and refreshes about every 30 seconds. Each link may refresh at most 30 times a minute; a screen that asks more often waits and retries. A client that keeps trying addresses that do not work is slowed down as well (20 failed lookups a minute per client address), so guessing links does not pay off.
- The list shows when each link was last used. **Revoke** a link as soon as its screen is retired: the screen shows "Wall link unavailable" on its next refresh. Links also stop working when they expire or when the person who created them is deleted.

> [!WARNING]
> Anyone who has the link sees the wall. Treat it like a password: do not post it in public channels, and revoke it if it leaks.

## For agents

The same list is available to the AI assistant and MCP clients as the `system.issues` tool, and acknowledge and snooze as tools of their own, with the same permissions. The task strip is the `triage.getMyTasks` tool (pass `scope` to match Home). Agents can list and revoke wall links (`triage.listWallLinks`, `triage.revokeWallLink`) but never create one, because a link is an anonymous credential.

```json
{ "tool": "system.issues", "input": { "scope": "teams" } }
```
