---
title: Home
description: Home says in one sentence what needs attention, lists incidents and systems together worst first, and keeps everything else below.
---

Home (`/`) answers one question: what needs attention right now? It collects every current problem you can see - failing health checks, missed SLOs, anomalies, open incidents, maintenance, dependency problems, log, metric and trace spikes and failed automation runs - in ONE list, worst first. An incident has one row, and a system with problems of its own has one row.

Home has two bands. The **top band** is always there: the verdict, **Needs attention**, **For you** and **Platform problems**. The **lower band** below it (Get started, Changed, Reliability, Coverage gaps, Announcements, the welcome tour and your dashboards) folds to its header line while anything is Down or Degraded, so a bad day shows the problem and nothing else. Click a section's title (the chevron beside it) to open it, and again to fold it. Your choice sticks for the rest of your visit, even when the data refreshes.

You see the list when your role has **View what needs attention**, or when one of your teams has a role on at least one system. In the second case the list (and the system page header, the Systems list and the Home badge) covers only the systems your teams have a role on. The same applies to the strip of your tasks, the wall screen and **Remind me later**: with only a team role they cover the systems your teams have a role on.

## The verdict

The line under the page title says what you are looking at, for example "Showing systems owned by Payments, Checkout (14) · Production". How fresh the data is stands in the top bar.

The bar below it says what needs attention in one sentence, for example "1 critical incident, 2 systems down, 1 degraded". A zero is never said. A system counts once, in the state of its worst problem: **down** for a critical or failing problem, **degraded** for a warning, **to watch** for something worth a look. What somebody is already handling is not part of the sentence; when nothing else is left, it reads "Everything here is already being handled".

- When problems of different states are listed, small counts next to the sentence show only the rows in that state. A line in the list says how many rows are hidden; click the count again or **Show all** to clear it.
- Click the **Up** count to open the Systems list.
- When everything is up and every source answered, the bar says "All 12 systems you can see are up".
- When a source could not be checked, the bar says so in plain words: "Anomalies are hidden by your role · ask an admin" for a source your role cannot read, or "Traces could not be checked · Try again" for one that failed. Home never reads green while something is missing: it says "No problems found in what could be checked" instead.
- When the whole read fails, the bar says "Couldn't check, trying again" and Home keeps trying. It never shows zeros for an answer it does not have.

With **My teams** or **Starred**, a line counts what lies outside your choice ("2 more outside My teams"); **Show** switches to **All**. It counts only systems you can see. A critical incident outside your choice is listed too, marked "Outside My teams", so a big outage is never invisible.

## Reading the list

The list starts with what nobody has yet, worst first:

| Column | An incident | A system |
| --- | --- | --- |
| **Status** | Its severity, for example Critical. | Down, Degraded or Watch. |
| **Name** | Its title; click it to open the incident. | Its name; click it to open the system. |
| **Problems** | Its number and the systems it affects, and "No update for 1 h" when nobody updated it for more than 30 minutes. | One chip per problem with the environment it is in, for example "Latency above normal (prod)", up to three, then "+N". "+2 downstream" means two other systems fail only because of this one. |
| **Owning team** | Who is handling it. | The team that owns it; "Payments (editor)" when no team owns it and an editor team stands in; "No owning team" otherwise, with **Assign** when you may manage the system. Below it, who is handling it. |
| **Since** | How long it has been open. | How long the oldest problem has been going on ("34m", "3h", "2d"), or "unknown". For a health check it counts from the first failing run. |
| Button | **View incident** | **View problem** when there is a problem page, else **View system**. |

A system whose only problem is a listed incident has no row of its own: open the incident's row to see it, with its buttons. So one outage is one row, not one row per system.

What somebody is already handling sits in a closed group at the end of the list, **Being handled (2)**. Open the group to see it.

Click a row, or the chevron at its end, to open it in place; click again to close it. Your choice sticks until you reload, even when the list refreshes. An open row shows:

- **Acknowledge** and **Remind me later**.
- "Also affects 2 downstream systems" when other systems depend on this one and have no problem of their own.
- Every problem: its kind (Check, Incident, SLO, Anomaly, Log pattern, ...), its title and how long it has been going on.
- Who is handling the system, and since when.

When only one or two things need attention, their rows start open. On a phone the rows become cards that open the same way.

**Folded counts** keep the list short. While a system has an open incident at least as bad as its failing checks, those checks fold into the incident ("3 checks · 18 alerts"). An incident never makes a down system look better: a down check stays its own problem and the system stays Down, on Home, the Systems list and the system page alike. A system whose only problem is that it depends on another failing system is listed under that system, and its own problems say "downstream of checkout-api". During maintenance, check failures of that system stay visible but dimmed and marked "expected during maintenance".

Before the first system exists, Home shows one card, **Welcome to Checkstack**, that says how to start, or whom to ask when you may not add systems. When your chosen scope has nothing in it (no starred system, no team that owns one), Home says why and offers **Show all systems**.

## Keyboard shortcuts

With focus outside a text field, the list works from the keyboard. Press `?` to see the list.

| Key | Does |
| --- | --- |
| `j` / `k` (or the arrow keys) | Move to the next / previous row |
| `Enter` | Open the row's primary target |
| `x` | Expand or collapse the row |
| `a` | Acknowledge the system |
| `s` | Open **Remind me later** |
| `?` | Show the shortcuts |

The shortcuts do nothing while you type, while a dialog is open, or with Ctrl, Cmd or Alt held (those belong to the command palette). `a` and `s` press the same buttons as the open row, so you can only use them where you are allowed to.

## Possible anomalies

- An unusual value that is not confirmed yet is only a **possible anomaly**. It is not a problem and never notifies, so it does not get a row. Home counts the systems that have one in a line under the list ("3 systems have possible anomalies"); **Review** opens the Anomalies page on them. A **confirmed** anomaly is ONE problem per health check and environment, named for the metric ("Response time above normal", or "3 metrics unusual") with "observed 412 ms vs normal 300 ms", and it links to its open problem.
- A health check's row shows how long it has been failing, and links to the open problem of that check.

## Platform problems

Below **For you**, **Platform problems** lists up to five open, recovering or flapping [problems](/checkstack/user-guide/concepts/problems/) that belong to no system, such as too many waiting jobs, a failing GitOps sync or a failing webhook endpoint, which the list cannot show. It never repeats a problem that is already listed and is hidden when there is nothing to list.

If you cannot see the list (a guest, or a team member whose team looks after no system), Home shows **Open problems**: the problems you can see, newest first. A guest also gets a card to sign in.

## Coverage gaps

A line near the bottom of Home counts the systems in your scope that lack something a system should have, for example "2 without owning team · 1 without checks · 3 without alert route". It counts only systems you can see, and a gap with no systems is left out; when every gap is empty the line is hidden. "With on-call people no channel reaches" counts the systems whose alerts go, right now, to somebody without a working notification channel outside Checkstack.

Each item opens the Systems list filtered to exactly the systems it counted (for example `/systems?coverage=no-owner`), with a removable filter chip and a line on how to fix the gap. The list keeps the scope and environment Home used, so it never disagrees with the count.

- **Without owning team**: no team owns the system. **Without checks**: no health check is assigned and enabled.
- **Without alert route**: nobody would be told when the system has a problem. A system has an alert route when a person, or a team with a working channel, follows it, follows a group it belongs to, or follows everything. A mute does not count as a route.

## Scope and environment

Use the switch in the page header to choose whose systems you see:

| Scope | Shows |
| --- | --- |
| **Starred** | The systems you starred in the sidebar. Star a system from the **Star** button next to its name. |
| **My teams** | Systems owned or edited by one of your teams. |
| **All** | Every system you can see. |

Without a choice, Home starts on **My teams** when your teams own systems, otherwise on **All**. Your choice is saved to your account, so Home opens on the same scope on every browser and device. It is also kept in the URL (`?scope=all`), so you can share it. Opening a link with a `?scope=` only changes that visit and does not replace your saved choice; use the switch to change what is saved. The first time you open Home after this was introduced, the choice your browser remembered before is imported once if you had saved nothing yet.

The **Environment** picker in the top bar applies too: with an environment selected, Home shows only that environment's issues (and issues that belong to no environment).

## Acknowledge and remind me later

- **Acknowledge** tells everyone that you are on it: the row says "Nico is handling it" and moves to **Being handled** at the end of the list. Everybody sees it, and it does not silence any notification. **Stop handling it** takes it back. It ends by itself when the system recovers or gets worse (a new kind of problem or a higher severity). Only people whose role has **Acknowledge problems** (the Responder role and above, or an owning team) and who can see the system get the button.
- **Remind me later** hides a system from your own Home and badge for 1 hour, 4 hours, 24 hours or until tomorrow at 9:00. Nobody else's Home changes. The system comes back early if it gets worse. Home says how many systems you hid; **Show them** lists them again.

What has ended is cleaned up in the background every 15 minutes, and a deleted system takes both with it.

## For you

Below the table, **For you** shows the things waiting for you as compact chips on one line, in the same scope as the list (Starred, My teams or All):

- **Your follow-up**: a system you are handling, or one you hid that has not come back yet. It links to the system. It goes away as soon as the system recovers, you stop handling it or its time is over (a background sweep every 15 minutes is the backstop).
- **Maintenance in 2 h**: a maintenance you can manage that starts within a day, soonest first. This is the "needs action" entry.
- **Upcoming maintenance** ("Maintenance in 3 d"): the next windows within 7 days (at most 3) on systems you can see. Anyone who can read a system sees them, not only the people who manage the maintenance. A window already shown as "needs action" is not repeated.
- **Your on-call**: a system you are on call for right now, resolved from its [on-call schedule](/checkstack/user-guide/concepts/on-call/) (a system's own attachment, else its group's, else its owning team's). Home shows one entry per system, and the entry goes away when your shift ends. A system label such as "On-Call" on a contact no longer counts.
- Also an open incident nobody has updated for an hour, and an automation run that failed.

A task chip links to what it concerns, for example the failed automation run. At most four show; the rest are counted ("+2 more tasks"). If your tasks could not be loaded, Home says so instead of hiding the line.

The strip follows the Home scope and the top bar's **Environment**: with an environment selected, it only lists systems that exist in that environment (a system assigned to no environment counts everywhere). A maintenance window has no environment of its own, so it shows when one of its systems is in scope.

Checkstack has no "assigned to you" concept. Triage does not assign problems to people, so the strip has no assigned items; use **Acknowledge** to say you are on something and the follow-up entry keeps it in front of you.

The line is hidden when there is nothing to do.

Announcements shown as a banner (placement **Banner only** or **Banner and Home**) appear once, in the banner at the top of every page. Home's own **Announcements** section (lower band) lists only the **Home only** ones, so an announcement is never shown twice. A dashboard's Announcements widget still shows **Banner and Home** announcements.

## Customize Home

**Customize home**, at the end of the page, lists the sections of the lower band with a switch each. Turn one off and it no longer shows on Home on any browser or device; turn it on again at any time. The top band cannot be hidden. Home also remembers when you last opened it, for the **Changed** section.

## The badge and the tab icon

The **Home** entry in the sidebar shows how many systems in your saved scope and the selected environment have problems nobody has acknowledged yet, with the worst status as its glyph. The badge and the tab icon follow the scope you saved, not a `?scope=` link you opened, so they agree on every device. The browser tab icon follows the same worst status, so you notice a problem even when Checkstack is in a background tab.

## Live updates

Home updates by itself when a problem starts, ends, or is acknowledged, and re-checks every minute as a safety net.

## Get started, Reliability and Changed

**Get started** is a short checklist from the tour's First steps chapter, limited to what you can do, with progress such as 2/5 and one button per step. It shows during the first week of your account and while a step you can finish is still open. If you are in no team and cannot add systems, it tells you to ask your admin to add you to a team. Choose **Not now** to dismiss it for good.

**Reliability** lists the SLOs of the systems you see on Home by the downtime they have left (at most five, with a bar and whether it is used too fast), the problems that opened three or more times in the last 7 days, and the next two maintenance windows. If you have no SLOs and may create one, it offers **New SLO**. A part you may not read is left out, and a part that fails to load says so with **Try again**.

**Changed** lists the problems that opened, recovered or got worse since your previous visit to Home, never looking back further than 24 hours, grouped as New, Recovered and Escalated with at most five items each. The header says the window, for example "since your last visit 3h ago" or "in the last 24h". It shows nothing when nothing changed.

## Pin dashboards below the list

Dashboards you pin show below the list on Home, so the charts you check every day sit right under what needs attention. See [system dashboards](/checkstack/user-guide/concepts/system-dashboards/) for how to pin one.

## Wall screen

Add `?kiosk` to Home's address (`/?kiosk`, or `/?kiosk&scope=teams`) to turn it into a wall screen for a TV. The sidebar and top bar disappear and the page switches to a dark theme without changing your saved theme. Press Esc to leave.

The wall shows:

- A header with the scope ("My teams"), the time and how fresh the data is. When the data stops refreshing for longer than two refresh intervals, the header says "Paused at 14:02" instead, so a frozen screen never looks current.
- A row of counts: how many systems are down, degraded, in maintenance, up and without data. Until the first answer the numbers are dashes, never zeros.
- One tile per system, problems first. Each tile shows the status glyph, the name, the state ("Down for 34 min", "Down for 34 min · INC-208", "Maintenance in 2h", "Downstream of checkout-api") and a heartbeat strip of the last 6 hours in 10-minute buckets. Maintenance windows are hatched in the strip.

Everything grows with the width of the screen, so a TV can be read from across the room. There is nothing to click.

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

The same list is available to the AI assistant and MCP clients as the `system.issues` tool, and acknowledging and hiding a system as tools of their own, with the same permissions. The task strip is the `triage.getMyTasks` tool (pass `scope` to match Home). Agents can list and revoke wall links (`triage.listWallLinks`, `triage.revokeWallLink`) but never create one, because a link is an anonymous credential.

```json
{ "tool": "system.issues", "input": { "scope": "teams" } }
```
