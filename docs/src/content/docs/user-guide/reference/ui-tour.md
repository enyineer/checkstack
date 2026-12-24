---
title: "UI tour"
description: "Annotated walkthrough of every page in the Checkstack UI - what each surface is for and the actions you can take from it."
---

This page lists every top-level surface in the Checkstack UI and explains, in one paragraph each, what you do there. Treat it as the map you reach for after a fresh install when something is "in the UI somewhere" but you cannot remember where. For the names themselves, see the [Glossary](/checkstack/user-guide/reference/glossary/); for where pages used to be, see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/).

The exact pages you see depend on which plugins are installed and on your permissions. Core pages are always present; plugin pages (Jenkins, Pushover, etc.) appear as their plugins are enabled.

## Sidebar layout

The sidebar has six areas and **Settings** at the bottom. The area you are in expands to list its pages:

| Area | Pages | URLs |
|---------|-------|------|
| **Home** | What needs attention, then your pinned dashboards | `/` |
| **Systems** | Systems, Dependency map, Groups, Environments | `/systems`, `/systems/map`, `/systems/groups`, `/systems/environments` |
| **Monitors** | Health checks, SLOs, Anomalies | `/health-checks`, `/slos`, `/anomalies` |
| **Incidents** | Incidents, Maintenance, Status pages | `/incidents`, `/maintenance`, `/status-pages` |
| **Explore** | Dashboards, Logs and metrics | `/dashboards`, `/signals` |
| **Automations** | Automations (tabs: Automations, Runs, Templates, Playground), Assistant memory, Assistant skills | `/automations`, `/automations/runs`, `/automations/templates`, `/automations/playground`, `/automations/assistant/memory`, `/automations/assistant/skills` |
| **Settings: Personal** | Profile, Notifications, Appearance, API tokens, Developer tools | `/settings/profile`, `/settings/notifications`, `/settings/appearance`, `/settings/api-tokens`, `/settings/developer` |
| **Settings: Organization** | Teams and access, Sign-in, Announcements, Notification routing, Secrets, Integrations, GitOps, Telemetry (sources and log, metric and trace streams), Wall links | `/settings/...` |
| **Settings: Platform** | Queue and cache, Plugins, Satellites, Script packages, Health checks, Findability, Usage reporting | `/settings/...` |

**Monitors**, **Explore** and **Settings** also have a landing page (`/monitors`, `/explore`, `/settings`) that lists their pages with a count where one helps, such as how many checks are failing.

The sidebar is either docked (a list with the open area expanded) or a labeled rail; the **Collapse** / **Expand** button at the bottom, or the `[` key, switches between them. In the rail, hover or focus an area to see its pages in a flyout. The area holding the page you are on is always open. **Settings** appears only if there is at least one settings page you can change something on.

Open **Settings** and the left column shows **Search settings** and the sections (**Personal**, **Organization**, **Platform**, each labeled with who it is for: you, managers, admins, then **Installation**), listing every settings page you can change something on. Organization and Platform pages you can only read are hidden (see [Settings pages](/checkstack/user-guide/reference/settings/)). **About this installation** is the last entry. Old URLs from earlier versions (such as `/catalog/` or `/healthcheck/config`) still work: they redirect to the new address and keep any query string. The search box in the top bar (`Cmd/Ctrl+K`) jumps to any page or command. The user guide opens from **Help > Documentation** in the account menu.

**Starred** and **Recent** sit at the top of the sidebar; systems show their current status before the name, and you can reorder Starred by dragging a row by its handle (or focus the handle, press Space and use the arrow keys). Recent also leads the search palette when you open it. Items you can no longer read disappear from both lists. The top bar holds search, the freshness marker, the **Environment** picker, the time range (on pages that show data over time), the Assistant toggle (only if you may use the assistant; on narrow screens it opens as a sheet), the notification bell and the account menu (Settings, Help, About this installation, Sign out; the header links to your profile). See [Navigating the app](/checkstack/user-guide/concepts/navigating-the-app/).

Each feature has a single entry and a single page. **Systems**, **Incidents**, **Maintenance** and **SLOs** list everything you may read and add the management controls (create, edit, resolve, bulk actions) when you are allowed to manage them.

## Home

### Triage

The default landing page once you are signed in (`/`). It lists only the systems that need attention right now - failing checks, missed SLOs, anomalies, open incidents, maintenances, dependency problems, signal spikes and failed automation runs - in one table, a row per system, worst first, and folds every healthy system into one line. Click a count above the table to filter it, and a row to expand its issues and actions. Switch the scope between **Starred**, **My teams** and **All**, **Acknowledge** a system so others know someone is on it, or **Snooze** it for yourself. **Your tasks** lists maintenances starting soon, stale incidents and failed automation runs. See [Home](/checkstack/user-guide/concepts/home/).

### Pinned dashboards

Dashboards you pin show below the list on Home. See [system dashboards](/checkstack/user-guide/concepts/system-dashboards/).

## Systems

### Systems

Every system you can read in one table, worst status first (`/systems`). Search, filter by group, tag or status, switch between **Table** and **Grouped** views, and open the **Preview** drawer for a system's current status, owners and shortcuts into its tabs without leaving the list. Managers click **Configure** to edit, clone, delete and bulk-assign systems in place, and **New system** to create one.

### System page

Opens when you click any system (`/systems/<id>`). A status banner at the top says what is wrong and offers the next step (**Open INC-208**, **Declare incident**, **Open maintenance**); a right rail lists owners, contacts, dependencies and recent changes. The tabs split the system's data, each with its own URL (`/systems/<id>/<tab>`):

- **Overview** - summary cards for checks, SLOs and open incidents.
- **Checks** - the health checks assigned to this system, with their latest results and history.
- **SLOs** - the system's SLOs and the downtime they have left.
- **Incidents** - incidents and maintenance windows touching the system.
- **Anomalies** - active spikes and drift on the system's metrics.
- **Logs and metrics** - the log, metric and trace streams linked to the system.
- **Dependencies** - what the system depends on and what depends on it.
- **Dashboards** - dashboards built for this system.
- **Settings** - about, contacts, links, groups, ownership and access, notifications, assistant memory, and delete.

The header's **...** menu collects actions such as **New health check**, **New SLO**, **Declare incident** and **Schedule maintenance**. See [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/#the-system-page).

### Dependency map

How your systems depend on each other (`/systems/map`), as a map or a list. It opens on failing systems. Drag from the dot on the right of a system to another one to connect them; the color of a line shows what a failure does.

### Groups and Environments

**Groups** (`/systems/groups`) keeps the systems of one team or product together. **Environments** (`/systems/environments`) defines where systems run, with custom fields that health checks can template. See [Environments](/checkstack/user-guide/concepts/environments/).

## Monitors

### Health checks

The index of every health check configuration (`/health-checks`), with tabs: **Checks** (every check with its status, schedule and the systems it runs on) and **Runs** (every run across checks, `/health-checks/runs`). The platform notification defaults are in **Settings > Platform > Health check settings** (`/settings/health-checks`, admins only). **New health check** opens the health check editor for a new check at `/health-checks/new`, starting with the check type.

### Health check editor

One page with one **Save** for a new check (`/health-checks/new`) and an existing one (`/health-checks/<configId>`): **What to check** (the type as chips plus **More types**, its settings and the check items), **Rules** (when a run is healthy), **Where it runs** (the systems, locations, environments and schedule, with per-system overrides), **Alerting** (thresholds, recovery and notifications) and **More** (retention, ownership and plugin sections such as anomaly defaults). A test panel runs the draft and turns picked values into rules. See [The health check editor](/checkstack/user-guide/concepts/health-checks/#the-health-check-editor).

### Health check history and runs

Open a check from a system's **Checks** tab for its history on that system (`/health-checks/<configId>/systems/<id>`, under **Monitors > Health checks**). The chart re-aggregates on the fly across raw/hourly/daily storage tiers (see [Retention and limits](/checkstack/user-guide/reference/retention-and-limits/)), so the same page works for "the last hour" and "the last year". Click a point or a row to open a single run (`.../runs/<runId>`) with the strategy-specific result payload (status code, stdout/stderr, query result, ...) plus latency and timestamp.

### SLOs

One table of every objective, worst first (`/slos`), and a page per objective (`/slos/<id>`) with its trend, its downtime and the causes, and the days on target. See [SLOs](/checkstack/user-guide/concepts/slo/).

### Anomalies

Every detected anomaly (`/anomalies`), with **Open**, **Possible**, **Ignored** and **History** views, and the detection **Settings** per health check. See [Anomaly detection](/checkstack/user-guide/concepts/anomaly-detection/).

## Incidents

### Incidents page

Lists current incidents across all systems you have access to (`/incidents`); tick **Show resolved** to include resolved ones. If you can manage incidents the same list adds **Report incident**, edit, resolve, and bulk actions. Filter by status, severity, or affected system. **Checkstack does not auto-open incidents from failing health checks**; they are explicit operator-reported events. See [Incidents are manual](/checkstack/user-guide/troubleshooting/faq/#are-incidents-auto-created) in the FAQ for the rationale.

### Incident page

The page for a single incident (`/incidents/<id>`). From here you write timeline updates, change status, attach affected systems, link to an integration ticket (Jira if installed), and resolve the incident. The `suppressNotifications` toggle silences alert dispatch for the incident's lifetime - see [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

### Maintenance

Lists past and scheduled maintenance windows (`/maintenance`). If you can manage maintenance, **Schedule maintenance** adds a window with a start/end time, a set of affected systems, and optional `suppressNotifications` to keep the window quiet. Scheduling and editing happen on a full-page editor (`/maintenance/new`, `/maintenance/<id>/edit`). Each window has its own page (`/maintenance/<id>`) to post updates, with **Edit** to change dates and affected systems. A system's maintenance history is on its **Incidents** tab.

### Status pages

Every status page you may see (`/status-pages`), with its state and audience; open one for the builder (`/status-pages/<id>`). See [Status pages](/checkstack/user-guide/concepts/status-pages/).

## Explore

### Dashboards

Every dashboard you can view, grouped by system with global dashboards first (`/dashboards`). Open one at `/dashboards/<id>`; **Query** (`/dashboards/explore`) builds a single panel from a signal query. See [System dashboards](/checkstack/user-guide/concepts/system-dashboards/).

### Logs and metrics

Search logs, metrics and traces across every stream you can read (`/signals`, with **Logs**, **Metrics** and **Traces** tabs). A single stream opens at `/signals/logs/streams/<id>` (or `metrics`, `traces`). See [Logs, metrics and traces](/checkstack/user-guide/concepts/signals-explorer/).

## Automations

The Automations page has four tabs, each with its own address:

- **Automations** lists every automation you can see, grouped, with its last run and an enable switch.
- **Runs** lists every automation's runs, newest first, with a status filter. It needs the global automation read permission; if your access comes from a team, open an automation and use its **Runs** instead.
- **Templates** starts a new automation, blank or from a ready-made template. **New automation** opens it. You see it when you may create automations.
- **Playground** evaluates a template or condition against sample JSON.

**Assistant memory** and **Assistant skills** sit under Automations too. The assistant itself is not a sidebar entry: open it from the top bar (`Ctrl+J` / `Cmd+J`) beside any page, or use **Open full view** in the panel to continue at `/assistant`.

## Notifications

### Notifications inbox

The bell in the top bar opens your notifications; the full inbox is at `/notifications`. It lists every notification dispatched to you. Use it to verify a notification actually fired.

### Your notification settings

**Settings > Personal > Notification settings** (`/settings/notifications`): your delivery channels (email, Slack, Teams, ...) and the **Following** section, which lists everything you follow or muted. You follow things with the **Follow** button on their pages. Each available channel type comes from an installed `notification-*` plugin.

### Deliveries

**Settings > Organization > Notification routing > Deliveries** (`/settings/notification-routing/attempts`): the audit log of every notification dispatch, with the person, the notification, the channel and the status. Reach for this when "I didn't get a notification" - it tells you whether the platform tried, succeeded, or skipped.

## Settings

Settings collects everything you configure rather than operate, in three groups (Personal, Organization, Platform) and one page about the installation. [Settings pages](/checkstack/user-guide/reference/settings/) lists every page with its address. A few pages worth knowing:

### Profile

**Settings > Personal > Profile** (`/settings/profile`): change your display name, email and password, review sessions and connected apps, get the instructions to connect an AI agent (MCP client), and see the teams you belong to.

### API tokens

**Settings > Personal > API tokens** (`/settings/api-tokens`): create and revoke [personal access tokens](/checkstack/user-guide/reference/personal-access-tokens/). Machine-to-machine API keys for the public REST API are applications under **Teams and access** (see [API keys](/checkstack/user-guide/reference/api-keys/)).

### Appearance

**Settings > Personal > Appearance** (`/settings/appearance`): theme (light, dark, system), density, time zone, **Reduce motion**, and restoring dismissed tips.

### Teams and access, Sign-in

**Teams and access** (`/settings/access`) manages teams, users, roles and applications. **Sign-in** (`/settings/sign-in`) enables and configures sign-in strategies (credential, GitHub OAuth, SAML, LDAP), self-registration and the MCP server.

### Integrations

**Settings > Organization > Integrations** (`/settings/integrations`): one row per installed integration provider (Jira, webhooks, Teams, Webex, ...). Open a provider (`/settings/integrations/provider/<providerId>`) to manage its connections: a single provider can power several connections, each with its own credentials and target.

### GitOps

**Settings > Organization > GitOps** (`/settings/gitops`) lists registered GitOps providers (Git repos, file-system mounts, etc.) and the sync status of GitOps-managed objects. Each provider is the source of truth for a set of YAML manifests; changes there are reconciled into Checkstack on every sync. The **Kind registry** (`/settings/developer/kind-registry`, under **Developer tools**) lists every YAML kind a plugin has registered. See [GitOps kinds](/checkstack/user-guide/reference/gitops-kinds/) for the YAML schema reference.

### Queue and cache

**Settings > Platform > Queue and cache** (`/settings/queue-and-cache`): which queue backend (in-memory vs BullMQ) and which cache backend are active, with their live state: the jobs that wait, run, are delayed or failed, and which consumer they belong to. Saving another queue backend moves the waiting jobs and schedules to it. Admins only.

### Plugins

**Settings > Platform > Plugins** (`/settings/plugins`) lists every plugin loaded in the current process. Core plugins show as "Built-in" and cannot be uninstalled; runtime plugins show with an Uninstall action. **Install plugin** (`/settings/plugins/install`) installs from an npm package, a GitHub release URL, an uploaded tarball, or the curated catalog (see [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/)). **Plugin events** (`/settings/plugins/events`) is the lifecycle log for every install/uninstall step on every replica: use it when an install reports success but a plugin is missing.

### Satellites

**Settings > Platform > Satellites** (`/settings/satellites`): every registered satellite agent with whether it is connected, its last heartbeat and its capabilities. **New satellite** issues a new client id and token pair that you paste into a satellite container's `CHECKSTACK_SATELLITE_CLIENT_ID` and `CHECKSTACK_SATELLITE_TOKEN` env vars.

### Usage reports and search statistics

**Settings > Platform > Health check settings** (`/settings/health-checks`): the defaults every health check uses unless it sets its own. You change the notification defaults here; the built-in status thresholds (Degraded after 2 failed runs in a row, Down after 5) and run history retention (every run for 7 days, hourly summaries for 30 days, daily summaries for 365 days) are shown read-only, and a check sets its own in the check editor. Admins only.

The **Usage reports** tab of **Settings > About this installation** (`/settings/about/usage-reports`): choose what anonymous usage data this installation shares (`off`, `basic`, `usage` or `errors`) and preview exactly what the next report would contain. See [Usage reporting](/checkstack/user-guide/reference/usage-reporting/). **Settings > Platform > Findability** (`/settings/findability`) is the opt-in, aggregate counter of how people find pages; it stays on this instance (see [Findability telemetry](/checkstack/user-guide/reference/findability-telemetry/)).

### About

**About** (`/settings/about`, also **About this installation** in the account menu) shows two version numbers and every loaded plugin with its version. Use this when filing bugs - it is the fastest way to confirm what is actually running.

The two numbers are different on purpose:

- **Checkstack Release** is the number to quote in a bug report. It matches the GitHub release tag, the Docker image tag, and the release announcement, and it advances on every release.
- **Checkstack Core** is the `@checkstack/backend` package's own version. It only advances when that package changes, so it is normally lower than the release version. A mismatch between the two is expected, not a fault.

## Where to go next

- [Configuration reference](/checkstack/user-guide/reference/configuration/) - the env vars that govern what you see here.
- [Retention and limits](/checkstack/user-guide/reference/retention-and-limits/) - how long the platform keeps the data behind these pages.
- [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) - the walkthrough for adding new pages to the app.
