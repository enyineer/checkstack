---
title: Catalog and dashboards
description: How the catalog of systems, Home's triage list and dashboards fit together, and how problems from every feature reach the same place.
---

Three surfaces answer three different questions. The **catalog** (the **Systems** area) answers "what do we run?". **Home** answers "what needs attention right now?". **Dashboards** answer "how is this doing over time?". This page shows how they connect. Each has its own page with the details, linked below.

## The catalog

The catalog holds your **systems** (the logical services you monitor), the **groups** that organize them, the **environments** they run in, and the **dependencies** between them. A system is a logical unit, not a host or a pod: a database, an API, a worker, a third-party endpoint. Systems carry contacts and links so responders know who owns a service and where its runbook is.

Open **Systems** (`/systems`) to browse every system, worst first, as a table or grouped with health rollups. Managers switch to **Configure** mode (`/systems?configure=1`) to add and edit systems. Everything else in Checkstack attaches to a system: health checks, SLOs, incidents, maintenance windows and dashboards. [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/) covers the catalog and the system page in depth.

## Home: what needs attention

Home (`/`) is the landing page. It is a triage list: every current problem you can see, grouped by system and worst first, with **Acknowledge** and **Snooze**. Healthy systems fold into one line at the bottom, so a wall of green never hides the few systems that matter. See [Home](/checkstack/user-guide/concepts/home/).

### Issues

An **issue** is one piece of "needs attention" state that a feature reports about a system. Every monitoring feature contributes its own kind, and triage merges them per system.

| Source | An issue means |
|--------|----------------|
| [Health checks](/checkstack/user-guide/concepts/health-checks/) | A check is failing or degraded, one issue per check and environment. |
| [Incidents](/checkstack/user-guide/concepts/incidents/) | An incident is open against the system. |
| [SLOs](/checkstack/user-guide/concepts/slo/) | An SLO is missed or has little downtime left. The system reads Degraded, never Down. |
| [Anomaly detection](/checkstack/user-guide/concepts/anomaly-detection/) | A metric is behaving unusually. |
| Dependencies | An upstream system the system relies on has a problem. |
| [Maintenances](/checkstack/user-guide/concepts/maintenances/) | A maintenance window is active for the system. |
| Log, metric and trace streams | A linked stream shows an error spike or a failing scrape. |
| [Automations](/checkstack/user-guide/concepts/automations/) | An automation run failed. |

Each issue has a severity, a title, a short detail and usually a link to the page that explains it. Severity is about urgency in the list; a system's health status (healthy, degraded, unhealthy) is a separate vocabulary. A system can be healthy and still carry an issue, such as an active maintenance or an anomaly.

### Dependency problems

Because the catalog records dependencies, a problem can surface on a system that is itself fine. When an upstream goes unhealthy, its dependents are folded under it ("Also affects 2 downstream systems") and, depending on the dependency's impact type, their own derived health can change too. You see the root cause and everything it drags down in one place. See [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/) for the dependency impact model.

### The assistant reads the same list

When you ask the assistant "what is wrong?", its `system_issues` tool reads the same triage list Home shows, so its answer matches what you see on screen and respects the same access limits.

## Dashboards

Dashboards are grids of panels you build for the things you want to watch over time: latency and success rate, SLO budgets, metric, log and trace panels. Build them under **Explore > Dashboards** (`/dashboards`), or attach one to a system as its **Dashboards** tab. See [System dashboards](/checkstack/user-guide/concepts/system-dashboards/).

Below what needs attention, Home shows the dashboards you pinned. Nothing is pinned by default. See [Pin dashboards to Home](/checkstack/user-guide/concepts/system-dashboards/#pin-dashboards-to-home).

The sections of the start page are also available as ready-made panels you can place on any dashboard:

- **System health**, the same triage groups as the Home list, as problem cards.
- **Upcoming maintenance**, the soonest scheduled [maintenance](/checkstack/user-guide/concepts/maintenances/) windows that have not started yet. A scheduled window is not an issue (nothing is broken yet), so this panel is the forward-looking companion to the active-maintenance issues.
- **Welcome**, **Announcements** and **Recent activity**, a feed of the latest health-check runs.

## Who can see and change a dependency

A dependency connects two systems, and both ends count. A team with any role on **either** system sees the dependency. Creating, editing or deleting one needs the Editor role on **both** systems (or a role that lets you manage all dependencies), because the edge changes what both systems depend on. The target picker when you connect two systems only offers systems you can change, and an edge you cannot change on both ends is shown read-only. If both systems are **Private**, the dependency is hidden from everyone without a team role on one of them. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Where to go next

- [Home](/checkstack/user-guide/concepts/home/) for acknowledging, snoozing and scope.
- [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/) for the catalog.
- [System dashboards](/checkstack/user-guide/concepts/system-dashboards/) for building panels.
