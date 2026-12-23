---
title: "Navigation changes"
description: "Where every page moved in the redesigned navigation: old sidebar groups and old URLs mapped to their new place and address."
---

The redesigned navigation gives every page one place in a fixed tree and a short, plural address such as `/systems` or `/health-checks`. This page maps the old sidebar groups and the old URLs to where the pages live now. Every old URL still works: it redirects to the new address and keeps its query string, so bookmarks, links in old notifications and emails, and links in other tools keep working.

## The new sidebar

The sidebar has six areas and **Settings** at the bottom. Settings has three groups, by audience, plus **About this installation**, and shows only the pages where you can change something.

| Area | Pages |
| --- | --- |
| **Home** | What needs attention right now (triage), then the dashboards you pinned |
| **Systems** | Systems, Dependency map, Groups, Environments |
| **Monitors** | Health checks, SLOs, Anomalies |
| **Incidents** | Incidents, Maintenance, Status pages |
| **Explore** | Dashboards, Signals |
| **Automations** | Automations, Assistant memory, Assistant skills |
| **Settings > Personal** | Profile, Notification settings, Appearance, API tokens, Developer tools |
| **Settings > Organization** | Teams and access, Sign-in, Announcements, Notification routing, Secrets, Integrations, GitOps, Telemetry, Wall links |
| **Settings > Platform** | Queue and cache, Plugins, Satellites, Script packages, Findability |

The assistant is not a sidebar entry: open it from the top bar (`Ctrl+J` / `Cmd+J`) or go to `/assistant`. **About this installation** (version, updates and usage reports) is in the account menu and at `/settings/about`. The user guide opens from **Help > Documentation** in the account menu. See [Navigating the app](/checkstack/user-guide/concepts/navigating-the-app/) for the top bar, Starred and Recent.

## Old sidebar groups

The old sidebar had the groups **Workspace**, **Reliability**, **Automation**, **Settings**, **Platform**, **Developer** and **Documentation**, plus the Dashboard at the top.

| Old group: entry | Where it is now |
| --- | --- |
| Dashboard (home page) | **Home**. What needs attention is listed first; pin any dashboard below it. `/?view=dashboard` opens Home |
| Workspace: Catalog | **Systems** |
| Workspace: Catalog management, "Manage systems" | **Systems**, **Configure** mode (`/systems?configure=1`) |
| Workspace: Dependency map | **Systems > Dependency map** |
| Workspace: Status pages | **Incidents > Status pages** |
| Workspace: AI assistant, Assistant memory, AI skills | The chat is the Assistant panel; memory and skills are in **Automations** |
| Workspace: Announcements | **Settings > Organization > Announcements** |
| Reliability: Health checks, SLOs | **Monitors** |
| Reliability: Incidents, Maintenances | **Incidents** |
| Reliability: Satellites | **Settings > Platform > Satellites** |
| Reliability: Log streams, Metric streams, Trace streams, Sources | Searching: **Explore > Signals**. Stream setup: **Settings > Organization > Telemetry** |
| Automation: Automations | **Automations** |
| Settings: Auth settings, Teams | **Settings > Organization > Teams and access** and **Sign-in** |
| Settings: Notification settings, Subscriptions | **Settings > Personal > Notification settings** (Subscriptions is now the **Following** section) |
| Settings: Secrets | **Settings > Organization > Secrets** |
| Platform: GitOps, Integrations | **Settings > Organization > GitOps** and **Integrations** |
| Platform: Plugin Manager, Infrastructure | **Settings > Platform > Plugins** and **Queue and cache** |
| Developer: Script packages, Script sandbox, API docs | **Settings > Platform > Script packages** (with its Sandbox section), and **Settings > Personal > Developer tools** (API reference and Kind registry) |
| User menu: Profile, Theme | **Settings > Personal** (open **Settings** from the account menu; the menu header links to your profile) |

## Systems

```text
/catalog                                                     ->  /systems
/catalog/config, /systems/config                             ->  /systems?configure=1
/catalog/config?tab=groups                                   ->  /systems/groups
/catalog/config?tab=environments                             ->  /systems/environments
/catalog/config?action=create                                ->  /systems/new
/catalog/system/<id>                                         ->  /systems/<id>
/incident/system/<id>/incidents                              ->  /systems/<id>/incidents
/maintenance/system/<id>/history, /systems/<id>/maintenance  ->  /systems/<id>/incidents?kind=maintenance
/dependency/map                                              ->  /systems/map
/dependency/system/<id>                                      ->  /systems/<id>/dependencies
```

The old system detail page is now the system page with tabs (Overview, Checks, SLOs, Incidents, Anomalies, Signals, Dependencies, Dashboards, Settings). See [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/#the-system-page).

## Monitors

```text
/healthcheck/config                                 ->  /health-checks
/healthcheck/config?action=create                   ->  /health-checks?action=create
/healthcheck/config/create                          ->  /health-checks/new
/healthcheck/config/<configId>/edit                 ->  /health-checks/<configId>
/healthcheck/history                                ->  /health-checks/runs
/healthcheck/history/<systemId>/<configId>          ->  /health-checks/<configId>/systems/<systemId>
/healthcheck/history/<systemId>/<configId>/<runId>  ->  /health-checks/<configId>/systems/<systemId>/runs/<runId>
/systems/<systemId>/health-checks/<configId>        ->  /health-checks/<configId>/systems/<systemId>
/systems/<systemId>/health-checks/<configId>/runs/<runId>  ->  /health-checks/<configId>/systems/<systemId>/runs/<runId>
/slo, /slo/config, /slos/config                     ->  /slos
/slo/config?action=create (also /slos/config)       ->  /slos?action=create
/slo/<id>, /slo/config/<id>                         ->  /slos/<id>
```

**Anomalies** (`/anomalies`) is new: one list of every detected anomaly, plus the detection rules.

## Incidents

```text
/incident, /incident/config, /incidents/config  ->  /incidents
/incident/<id>                                  ->  /incidents/<id>
/maintenance/config                             ->  /maintenance
/maintenance/config?action=create                ->  /maintenance?action=create
/statuspage                                     ->  /status-pages
/statuspage/<id>                                ->  /status-pages/<id>
```

Published status pages keep their public addresses (`/statuspage/view/<slug>` and custom domains).

## Explore

```text
/logstream/<streamId>     ->  /signals/logs/streams/<streamId>
/metricstream/<streamId>  ->  /signals/metrics/streams/<streamId>
/tracestream/<streamId>   ->  /signals/traces/streams/<streamId>
```

**Signals** (`/signals`) is new: one explorer that searches logs, metrics and traces across every stream you can read. See [Signals explorer](/checkstack/user-guide/concepts/signals-explorer/). Dashboards keep their addresses (`/dashboards`, `/dashboards/<id>`, and the public `/dashboards/public/<id>`).

## Automations

```text
/automation                        ->  /automations
/automation/new, /automations/new  ->  /automations/templates
/automation/new/blank              ->  /automations/new/blank
/automation/playground             ->  /automations/playground
/automation/<id>                   ->  /automations/<id>
/automation/<id>/runs              ->  /automations/<id>/runs
/automation/<id>/runs/<runId>      ->  /automations/<id>/runs/<runId>
/ai/chat                           ->  /assistant
/ai/memories                       ->  /automations/assistant/memory
/ai/skills                         ->  /automations/assistant/skills
```

## Settings

```text
/auth/profile                                               ->  /settings/profile
/auth/change-password                                       ->  /settings/profile/password
/notification                                               ->  /notifications (your inbox)
/notification/settings                                      ->  /settings/notifications
/notification/subscriptions                                 ->  /settings/notifications/subscriptions (Following)
/notification/delivery-attempts                             ->  /settings/notification-routing/attempts
/auth/settings                                              ->  /settings/access
/auth/settings?tab=users (also roles, applications, teams)  ->  /settings/access/users (and so on)
/auth/settings?tab=strategies (also registration, mcp)      ->  /settings/sign-in/strategies (and so on)
/auth/teams                                                 ->  /settings/access/teams
/announcement/manage                                        ->  /settings/announcements
/secrets                                                    ->  /settings/secrets
/integration                                                ->  /settings/integrations
/integration/connections/<providerId>                       ->  /settings/integrations/provider/<providerId>
/gitops                                                     ->  /settings/gitops
/gitops/providers                                           ->  /settings/gitops/providers
/gitops/status                                              ->  /settings/gitops/status
/gitops/secrets                                             ->  /settings/secrets?usedBy=gitops
/gitops/kinds, /settings/kind-registry                      ->  /settings/developer/kind-registry
/telemetry/sources, /settings/telemetry-sources             ->  /settings/telemetry
/logstream                                                  ->  /settings/telemetry/log-streams
/metricstream                                               ->  /settings/telemetry/metric-streams
/tracestream                                                ->  /settings/telemetry/trace-streams
/pluginmanager                                              ->  /settings/plugins
/pluginmanager/install                                      ->  /settings/plugins/install
/pluginmanager/events                                       ->  /settings/plugins/events
/satellite                                                  ->  /settings/satellites
/script-packages                                            ->  /settings/script-packages
/script-packages/sandbox                                    ->  /settings/script-packages/sandbox
/infrastructure/config                                      ->  /settings/queue-and-cache
/infrastructure/config?tab=cache                            ->  /settings/queue-and-cache/cache
/api-docs                                                   ->  /settings/developer
/about                                                      ->  /settings/about
```

See [Settings pages](/checkstack/user-guide/reference/settings/) for what each page controls.

## What did not move

- Sign-in pages (`/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`) keep their addresses, so emailed reset links still work.
- Public status pages and public dashboards keep their addresses.
- Page addresses redirect to their new place. API paths are a separate matter: every plugin contract is now versioned (`/api/<plugin>/v1/...` and `/rest/<plugin>/v1/...`), and the unversioned `/api/<plugin>/...` and `/rest/<plugin>/...` paths keep working as an alias of v1. Some procedures were renamed in 1.0 (for example `catalog.getSystems` is now `catalog.listSystems`), which changes their REST paths. See [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/) and [Upgrading to 1.0](/checkstack/user-guide/installation/upgrading-to-1-0/) for the rename list, and the release notes for the per-package changelog.

## Find a page quickly

Press `Ctrl+K` / `Cmd+K` anywhere and type what you are looking for, an old name included: "catalog" finds Systems, "infrastructure" finds Queue and cache. Settings pages also have a search box in the settings navigation.

```text
Ctrl+K  ->  "catalog"         ->  Systems
Ctrl+K  ->  "infrastructure"  ->  Settings > Platform > Queue and cache
```
