---
title: "Glossary"
description: "One name per object: the terms Checkstack uses in the sidebar, breadcrumbs, page titles and docs, with where each one lives."
---

Checkstack uses one name for each kind of object, and the same name appears in the sidebar, the breadcrumbs, page titles, search and these docs. This page lists those names in sentence case, what each one means, and where to find it. Older names that you may still see in bookmarks or earlier docs are listed under [Retired names](#retired-names).

## Things

| Term | What it is | Where it lives |
| --- | --- | --- |
| **System** | The logical thing you monitor: a service, an API, a database, a job. Everything else attaches to a system. | **Systems** (`/systems`); one system at `/systems/<id>` |
| **Group** | A flat label that bundles systems, for example by team or tier. A system can be in several groups. | **Systems > Groups** (`/systems/groups`) |
| **Environment** | Where a system runs (production, staging, a region), with custom fields. One system attaches to many environments. | **Systems > Environments** (`/systems/environments`); the top bar's environment picker |
| **Dependency** | A directed edge "this system depends on that one", with an impact type. | **Systems > Dependency map** (`/systems/map`); a system's **Dependencies** tab |
| **Health check** | A probe configuration (a strategy plus its settings and assertions) assigned to one or more systems. | **Monitors > Health checks** (`/health-checks`); a system's **Checks** tab |
| **Run** | One execution of a health check (or of an automation) and its result. | **Monitors > Health checks > Runs** (`/health-checks/runs`); an automation's **Runs** |
| **SLO** | A service-level objective: a target for a system's availability over a period, and the downtime it allows. | **Monitors > SLOs** (`/slos`); a system's **SLOs** tab |
| **Anomaly** | A metric reading that drifts from its learned baseline. It never changes a system's health on its own. | **Monitors > Anomalies** (`/anomalies`); a system's **Anomalies** tab |
| **Incident** | A human-declared, unplanned disruption with a status timeline. Checkstack does not open incidents on its own. | **Incidents** (`/incidents`); a system's **Incidents** tab |
| **Informational** | The label for a `minor` incident severity. It carries no status color (info is neutral). The stored and API value stays `minor`. | **Incidents**, severity column and filter |
| **Maintenance** | A planned window of work on systems, with a start and an end, that can silence notifications. One window is a "maintenance window". | **Incidents > Maintenance** (`/maintenance`) |
| **Status page** | A public or internal page that shows the state of chosen systems, incidents and maintenance. | **Incidents > Status pages** (`/status-pages`) |
| **Dashboard** | A grid of panels and widgets for one system or across systems. | **Explore > Dashboards** (`/dashboards`); Home's **Dashboard** view |
| **Logs, metrics and traces** | What your systems report about themselves: log lines, measured values and the path of one request. | **Explore > Logs, metrics and traces** (`/signals`) |
| **Stream** | A named container that receives one kind of data: a log stream, a metric stream or a trace stream. | Searching: **Explore > Logs, metrics and traces**. Setup: **Settings > Organization > Telemetry** |
| **Automation** | A trigger, optional conditions and a list of actions that run when something happens. | **Automations** (`/automations`) |
| **Assistant** | The built-in AI chat. It opens beside any page and knows which page you are on. | Top bar (`Ctrl+J` / `Cmd+J`); full view at `/assistant`; **Automations > Assistant memory** and **Assistant skills** |

## Places and people

| Term | What it is | Where it lives |
| --- | --- | --- |
| **Home** | The triage list: what needs attention right now, grouped by system. | `/` |
| **Team** | A group of users that owns or may change specific resources. | **Settings > Organization > Teams and access** (`/settings/access/teams`) |
| **Satellite** | A small agent that runs health checks and relays telemetry from another network. | **Settings > Platform > Satellites** (`/settings/satellites`) |
| **Integration** | A connection to an outside service (Jira, webhooks, ...) that automations use. | **Settings > Organization > Integrations** (`/settings/integrations`) |
| **Secret** | A named, encrypted value referenced as `${{ secrets.NAME }}`. | **Settings > Organization > Secrets** (`/settings/secrets`) |

## Status words

Every status uses one glyph and one word, so you can read it without relying on color:

| Word | Meaning |
| --- | --- |
| **Up** | The checks pass (`healthy` in the API). |
| **Degraded** | Working, but not as it should. |
| **Down** | The checks fail now (`unhealthy` in the API). |
| **Maintenance** | Inside a maintenance window. |
| **No data** | No result yet, or results stopped arriving. A system without checks shows **No data**, never **Up**. |
| **Paused** | Monitoring is paused. |

When several statuses apply, the worst one wins in this order: Down, Degraded, No data, Maintenance, Paused, Up.

## Run results

A status describes a system or a check right now. One run of a check is an event, so it has a result instead. Every page that lists or opens runs uses the same words:

| Word | Meaning |
| --- | --- |
| **Passed** | The run completed and every rule passed. |
| **Degraded** | The run completed, but a rule marked as degrading failed. |
| **Failed** | The run completed and a rule failed. |
| **Could not complete** | The probe could not complete (timeout, connection refused, DNS). |
| **Rule error** | A rule could not be evaluated. |

A check turns **Down** after the number of failed runs set in its alerting thresholds.

## Retired names

| Old name | Use instead |
| --- | --- |
| Catalog (as a page) | **Systems** |
| Catalog management, Manage systems | **Systems** in **Configure** mode |
| System detail page | The system page |
| Health check configuration | **Health check** |
| History (of a check) | **Runs** |
| Maintenances (as a menu entry) | **Maintenance** |
| AI chat | **Assistant** |
| Memories, Skills | **Assistant memory**, **Assistant skills** |
| Infrastructure | **Queue and cache** |
| Auth settings, Authentication | **Teams and access** and **Sign-in** |
| API docs | **Developer tools** |
| Theme | **Appearance** |

For the old addresses of these pages, see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/).

## Find a term in the app

Press `Ctrl+K` / `Cmd+K` and type a term from this page to jump to the page that holds it.

```text
Ctrl+K  ->  "anomalies"  ->  Monitors > Anomalies
```
