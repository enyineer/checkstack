---
title: Incidents
description: A manual record of a real-world outage. You open it, attach systems, post updates, and resolve it. Checkstack does not auto-open incidents.
---

An Incident is the human-driven record of a disruption: someone noticed something is broken, opened an incident, and the team is now coordinating the response. Checkstack tracks the full lifecycle (status, updates, links, affected systems) and keeps the timeline for postmortems. This page describes what incidents are, what they are not, and how they interact with the rest of the platform.

## What an incident is

Each incident has:

- A **reference** such as `INC-208`: a number assigned in creation order, unique on your instance. Use it to talk about an incident ("we are on INC-208"), to find it in the incident search (type `INC-208`, `208` or `#208`) and to open it with the API or the AI assistant (`incident.get` accepts the reference in place of the id). Incidents created before references existed were numbered in the order they were created.
- A **title** and an optional **description** to summarise the situation.
- A **status** that moves through the lifecycle below.
- A **severity**: **Informational**, **Major**, or **Critical**. Informational is stored and sent through the API, MCP and automations as `minor`; only the label differs.
- A list of **affected systems** (the catalog systems impacted by the disruption).
- An optional **health override** that forces the affected systems' health status while the incident is active, covered below.
- A timeline of **status updates** posted as the response progresses.
- Optional **hotlinks** (Jira ticket, runbook, chat thread, ...).
- A **suppress notifications** toggle, covered below.

Incidents live under **Incidents** in the sidebar (`/incidents`), with a list view, a page per incident (`/incidents/<id>`), and an editor.

## Incidents are manual

> [!IMPORTANT]
> Checkstack does not auto-open incidents from failing health checks. Incidents only exist because someone (or some external system) reported one.
>
> A failing health check changes a system's state, fires notifications, and shows up in the dependency map. It does not create or update incidents. The decision "is this important enough to track as an incident?" stays with operators.

This is a deliberate design choice. Auto-incident creation tends to either spam (one incident per flap) or silently miss the actually-important outages because the upstream signal was the wrong one. Checkstack's view is that the human noticing is part of the workflow.

There are two practical consequences:

1. When a system goes red, you still need to **open an incident** manually if you want one tracked.
2. When an incident is created, you choose which systems to attach. Checkstack does not guess.

If you do want incidents opened automatically, that is opt-in: build an automation on the health signals yourself - see [Build auto-incident automations](/checkstack/user-guide/guides/customise-auto-incident/). Nothing is seeded for you. To create incidents in another tool instead, look at [Integrations](/checkstack/user-guide/concepts/integrations/); the "system unhealthy" event can be forwarded to a webhook or a Jira project that you run on the receiving side.

## The lifecycle

Incidents move through a fixed set of statuses:

```text
              open                                              done
   +---------------+   +-----------+   +---------+   +------------+   +----------+
   | investigating |-->| identified|-->| fixing  |-->| monitoring |-->| resolved |
   +---------------+   +-----------+   +---------+   +------------+   +----------+
                                                                          ^
                                                  (any active status) ----+
```

- **investigating**: we know something is wrong, we are still figuring out what.
- **identified**: we know the cause, we are deciding how to fix it.
- **fixing**: we are applying the fix.
- **monitoring**: the fix is deployed, we are watching for recurrence before declaring victory.
- **resolved**: closed. The incident is in the past tense.

An incident is **active** as long as its status is anything other than `resolved`. The status is freely transitionable in the UI; you can skip forward or jump back if the situation regresses (`monitoring` -> `fixing` is fine).

Every status change is recorded as a status update on the timeline. You can also post updates without changing the status (for example, "redeployed the worker pool" while still in `fixing`).

## Affected systems

Attach the catalog systems the incident covers. This drives two things:

- It makes the incident discoverable from the system page: the system's **Incidents** tab lists it, and while it is open the status banner at the top of the system page links to it (**Open INC-208**).
- It scopes notification silencing (covered next).

You can attach systems when opening the incident or any time after.

## Override system health

Some things break in ways no automated check can see. A desktop app keeps
running but will not open because its licences were revoked; a vendor portal
answers health probes but returns wrong data; a physical device is unreachable
by any collector. For these, an incident can **override the health status of its
affected systems**.

When you open or edit an incident, set **Override system health** to one of:

- **No override** (the default): the incident does not touch derived health.
- **Degraded**: force the affected systems to `degraded`.
- **Unhealthy**: force the affected systems to `unhealthy`.

The override is a deliberate choice you make; it is **not** derived from the
incident's severity. While the incident is active, the chosen status is folded
into each affected system's derived health and shows up on every health surface:
the system health badge, dashboards, the dependency map, and status pages.

> [!IMPORTANT]
> The override participates in the same **worst-wins** rollup as the automated
> health checks, so it can only make a system look *worse*, never better. If a
> health check reports something worse than your override (you forced
> `degraded` but a check is `unhealthy`), the worse status wins. Forcing
> `healthy` is intentionally not offered - an incident cannot paper over a
> genuinely failing check.

The override is **active-only**: the moment you transition the incident to
`resolved`, it lifts automatically and the systems fall back to whatever their
health checks report. There is nothing to remember to switch back. A system with
no health checks at all still honours the override, so this is the way to give a
manually-monitored component a real status on your status page.

Where a system reads worse because of an incident, the health badge explains why
on hover (for example, "Unhealthy - forced by incident: License server
revoked"), so the override is never a mystery.

## Who is notified

People hear about a incident when they follow it, one of its affected systems, a group those systems belong to, or every incident (the **Follow incidents** button in the **Incidents** list header), and have not muted it. Use the **Follow** button on a row of the list or in the incident page header to follow one incident on its own. See [Notifications](/checkstack/user-guide/concepts/notifications/#who-gets-what-following).

## Problems behind an incident

An incident can be opened from a [problem](/checkstack/user-guide/concepts/problems/): **Open incident** on the problem page pre-fills a draft about the affected system ("Payments degraded", or "unavailable" for a critical problem) with a matching severity. Problems are linked to the incident when you open it from them, when you link them by hand (**Link to incident** on the problem page) and when the incident's suppression silences them.

- The incident page lists its **Linked problems** with their current state. Only people who can read a problem see it; a status-page reader never does.
- The problem page lists the incidents it is linked to, to people who can read the incident.
- Each linked problem's lifecycle (came back, recovered, still open) is added to the incident timeline as an **internal** update. Internal updates never notify followers and never appear on status pages, and the incident's own status never changes because of a problem.
- The public title and updates stay about the affected systems; the problem and its check names are named only in internal updates.

An automation can link problems too: give the **Create incident** (`incident.create`) step up to 20 problem ids in **Linked problems** (`fromProblemIds`). The service account the automation runs as must be able to read every one of them, or the step fails before anything is created. The problems are linked and listed in one internal update, exactly as when you open the incident from the problem page. When the step reuses a system's open incident (`dedupe_open_for_system`), the problems are linked to that incident instead.

```yaml
- id: open
  action: incident.create
  config:
    title: "{{ trigger.payload.systemName }} is degraded"
    severity: major
    systemIds: ["{{ trigger.payload.systemId }}"]
    fromProblemIds:                     # problem ids (UUIDs) or templates that render one
      - "0d9c3f5e-7a51-4f0c-9a43-2f1b8f6e2c11"
```

## Suppress notifications

Active incidents carry a **suppress notifications** toggle. When enabled, [problems](/checkstack/user-guide/concepts/problems/) on the incident's systems that START while the incident is active are silent for their whole life. The rule is "you hear the end of what you heard the start of":

- A problem that starts and ends during the incident sends nothing.
- A problem that starts during the incident and is still going when you resolve it (or switch suppression off, or remove its system) sends one "still open" message.
- A problem announced before the incident still sends its "recovered" message; only its "got worse" messages are skipped.
- Dependency cascade notifications that would fan out from a system on this incident are skipped.

What suppression does *not* cover:

- Notifications about the incident itself (created, status-changed, resolved). Those are the whole point of having an incident; silencing them would defeat the purpose.
- Notifications dispatched by plugins outside the problems platform.

Every problem the incident silences is linked to it and listed under **Linked problems** on the incident page.

> [!TIP]
> The typical pattern: open the incident, attach affected systems, enable Suppress notifications. The team is now reading the incident timeline for updates instead of getting paged on every flap. When the fix is deployed and you transition to `monitoring`, leave suppression on until you mark `resolved`.

For the full read-side contract see the developer-facing [Alert silencing](/checkstack/developer-guide/architecture/alert-silencing/) doc. The operator how-to is [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

## Severity

Severity is a label, not an automation. The platform does not change behaviour between informational and critical incidents; it is there so your team can filter and report on patterns. Use whatever scheme your team agrees on:

- **Informational** (`minor`): worth recording, with no status colour because it is not a degraded or down state. Limited impact, no customer effect.
- **Major**: real customer impact, but not a full outage.
- **Critical**: full outage or data-loss risk.

## Hotlinks

The incident's page has a **Links** section for free-form URL hotlinks. Common uses:

- The Jira or Linear ticket tracking remediation work.
- The chat thread where responders are coordinating.
- The runbook the responder is following.
- The status page entry the customer-comms team posted.

Hotlinks are just labelled URLs. They do not auto-update from anywhere.

## Incidents and integrations

Incidents emit lifecycle events the integration system can forward externally:

- An incident was created.
- An incident's status changed.
- An incident was resolved.
- A new update was posted.

An automation triggered by those events can post into Slack, file or update a Jira ticket, call a webhook, and so on. See [Integrations](/checkstack/user-guide/concepts/integrations/).

## Mass actions

The incidents list supports acting on many incidents at once. Select rows with
the leading checkboxes (or use "Select all"), then use the toolbar to:

- **Mass resolve**: mark every selected, still-open incident as resolved.
  Already-resolved rows in the selection are skipped.
- **Mass delete**: permanently delete the selected incidents. This is
  destructive and asks for confirmation first.

You can only select incidents you are allowed to manage: a checkbox appears only
on rows you can act on, so a team-scoped member sees checkboxes only for the
incidents their team manages. After a mass action, Checkstack shows a short
summary such as "3 resolved, 1 skipped" - a skipped entry is one that no longer
qualified (already resolved, deleted, or not yours to manage).

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Incidents** (`/incidents`) | One list for everyone: severity, title, status, systems and start time. Filter by status or severity, show resolved incidents, or add `?system=<id>` to list one system's incidents. If you may manage incidents (globally, or through a team that manages the incident or its system) you also get **Report incident**, the row actions and the checkboxes for mass resolve / mass delete. The old `/incidents/config` URL redirects here. |
| **Report incident** (`/incidents/new`) | A full-page editor: what happened (title, severity, description), affected systems and their health while the incident is open, notification suppression and the owning team. One **Report incident** button saves it and opens the new incident. Links can pre-fill it: `?system=<id>` (repeatable), `?title=`, `?severity=minor\|major\|critical`. |
| **Incident page** (`/incidents/<id>`) | Post updates, change status, manage hotlinks, and restrict team access - all self-persisting. **Edit** opens the editor (`/incidents/<id>/edit`) for the fields that save together (title, severity, description, affected systems, health override, suppression). |
| **System page, Incidents tab** (`/systems/<id>/incidents`) | Every incident reported against this system, with its maintenance windows in the same tab. **Declare incident** in the system's header menu opens the incident editor with the system preselected. |
| **Home** | Open incidents show up as rows on the affected system's card, with the incident as the card's main action. |

The **Incidents** entry in the sidebar shows how many incidents are open.

## Where to go next

- **Hands-on.** Walk through [Open and resolve your first incident](/checkstack/user-guide/guides/open-and-resolve-incident/).
- **Silencing.** Read [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) for the suppress-notifications walkthrough.
- **Planned downtime.** [Maintenances](/checkstack/user-guide/concepts/maintenances/) are the scheduled counterpart to incidents.
- **Forwarding outside.** [Integrations](/checkstack/user-guide/concepts/integrations/) can ship incident events to Slack, Jira, and other tools.
