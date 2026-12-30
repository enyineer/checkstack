---
title: "Extension catalog: all frontend slots"
description: "Every frontend slot in Checkstack with its id, owning package and a one-line description, linked to the plugin page."
---

Every frontend slot, grouped by plugin. Each plugin heading links to the page with the full definition and a usage example. See the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for the overview.

### [about](/checkstack/developer-guide/reference/extension-catalog/about/)

- `about.sections` (`@checkstack/about-common`): Render slot for the "About this installation" page.

### [auth](/checkstack/developer-guide/reference/extension-catalog/auth/)

- `auth.sign-in-method` (`@checkstack/auth-common`): Renders the interaction of a sign-in method whose client flow is `custom` (a passkey prompt, a device-code screen, an OTP step, ...).
- `auth.team-detail.sections` (`@checkstack/auth-common`): Sections other plugins add to a team's page under Settings &gt; Teams and access, below its members (e.g. the team's notification channels).

### [automation](/checkstack/developer-guide/reference/extension-catalog/automation/)

- `automation.entity-links` (`@checkstack/automation-common`): Contribution point for showing entity references (artifact keys, run subjects) as named links on automation pages.

### [catalog](/checkstack/developer-guide/reference/extension-catalog/catalog/)

- `catalog.browse-data-boundary` (`@checkstack/catalog-common`): Wrap the catalog browse page in a provider that loads your data for all its rows in one request, so what you add per row fetches nothing itself.
- `catalog.browse-health` (`@checkstack/catalog-common`): Report the health of all systems on the catalog browse page at once, for its status chips, group counts and health filter.
- `catalog.group-row` (`@checkstack/catalog-common`): A per-row cell of the groups table.
- `catalog.system-actions` (`@checkstack/catalog-common`): Slot for adding actions to the catalog system configuration page.
- `catalog.system-actions-menu` (`@checkstack/catalog-common`): Header overflow actions and banner primary candidates ("Declare incident", "Open INC-208", "New health check", ...).
- `catalog.system-bulk-actions` (`@checkstack/catalog-common`): Slot for adding BULK actions to the catalog systems management list, rendered in the multi-select action bar.
- `catalog.system-overview-cards` (`@checkstack/catalog-common`): Overview summary cards (heartbeat strips, SLO rulers, compact open-incident lists).
- `catalog.system-rail-sections` (`@checkstack/catalog-common`): Extra right-rail sections (e.g. a future on-call integration).
- `catalog.system-settings-sections` (`@checkstack/catalog-common`): Sections of the hub's Settings tab (ownership and access, assistant memory, notification follows, GitOps provenance, ...).
- `catalog.system-state-badges` (`@checkstack/catalog-common`): Slot for displaying system state badges.
- `catalog.system-tab-sections` (`@checkstack/catalog-common`): A section a second plugin adds to another plugin's (or a container) tab.
- `catalog.system-tabs` (`@checkstack/catalog-common`): One tab of the system hub: the component is the tab body.

### [dashboards](/checkstack/developer-guide/reference/extension-catalog/dashboards/)

- `dashboards.data-source` (`@checkstack/dashboards-common`): Data sources plugins contribute to system dashboards.
- `dashboards.template-panels` (`@checkstack/dashboards-common`): Contribute metadata-only panels to a dashboard template (such as the "overview" template), so each plugin adds the panels for its own data sources.
- `dashboards.visualization` (`@checkstack/dashboards-common`): Contribute a panel visualization to dashboards.

### [frontend-api, part 1](/checkstack/developer-guide/reference/extension-catalog/frontend-api/) · [frontend-api, part 2](/checkstack/developer-guide/reference/extension-catalog/frontend-api-part-2/)

- `core.dashboard.widget` (`@checkstack/frontend-api`): A section of the dashboards plugin's widget picker and the stacked fallback of Home.
- `core.forms.field-renderer` (`@checkstack/frontend-api`): Plugins contribute renderers for field kinds the built-in set cannot express (and may override a built-in kind with a higher `precedence`).
- `core.forms.options-resolver` (`@checkstack/frontend-api`): The ONE place a plugin supplies the options of a `field.options(ref)` field, whatever page the form is on (automation editor, health-check editor, settings).
- `core.home.section` (`@checkstack/frontend-api`): A section of the home page (`/`), in the top band (always shown, stacked by `order`) or the lower band (`band: "lower"`: folded while Home is red, hideable).
- `core.home.top` (`@checkstack/frontend-api`): Content rendered at the top of Home (`/`), right under the page title and above the rest of the page.
- `core.home.verdict-warning` (`@checkstack/frontend-api`): Warning chips in the verdict bar (such as "1,204 jobs waiting").
- `core.page.actions` (`@checkstack/frontend-api`): Small actions every page offers, in its title row before the "..." menu (the navigation plugin's star toggle).
- `core.settings.shell` (`@checkstack/frontend-api`): The settings shell: ONE filler (contributed by `@checkstack/settings-frontend`) wraps every page under `/settings` with the section nav, search and page gate.
- `core.shell.app-status` (`@checkstack/frontend-api`): Headless slot mounted ONCE by the app shell.
- `core.shell.banner` (`@checkstack/frontend-api`): Global banners rendered above the whole app chrome (announcements, a maintenance-mode notice, a license warning).
- `core.shell.headless` (`@checkstack/frontend-api`): Headless components mounted ONCE by the app shell (synchronizers, guards, registrars).
- `core.shell.ia-badge` (`@checkstack/frontend-api`): A live badge on a level-1 sidebar entry (e.g. open incidents).
- `core.shell.landing.stat` (`@checkstack/frontend-api`): A count on a shell landing page card (`/monitors`, `/explore`), e.g. "12 health checks".
- `core.shell.nav-item.decorator` (`@checkstack/frontend-api`): A small decoration (usually a status glyph) before a Starred / Recent entry that points at a resource.
- `core.shell.palette.results` (`@checkstack/frontend-api`): Headless sources of command palette rows that live on the client (the navigation plugin's Recent items).
- `core.shell.right-panel` (`@checkstack/frontend-api`): Page-aware right-hand panels (the Assistant).
- `core.shell.sidebar.mode` (`@checkstack/frontend-api`): A sidebar MODE: a section of the app (Settings) that replaces the app sidebar's contents with its own navigation, like the Settings of Linear or GitHub.
- `core.shell.sidebar.top` (`@checkstack/frontend-api`): The band above the level-1 sidebar entries (Starred and Recent).
- `core.shell.topbar.actions` (`@checkstack/frontend-api`): Right-hand top bar actions: notification bell and account menu.
- `core.shell.topbar.scope` (`@checkstack/frontend-api`): Global scope controls the shell cannot own because a domain plugin owns the data (the environment picker is contributed by the catalog plugin).
- `core.shell.topbar.search` (`@checkstack/frontend-api`): The top bar's search entry (the command palette trigger).
- `core.shell.user-menu.items` (`@checkstack/frontend-api`): The user menu's single item slot, rendered below the profile header and its divider.
- `core.signals.foreign` (`@checkstack/frontend-api`): Opt-in to another plugin's realtime signals.

### [healthcheck](/checkstack/developer-guide/reference/extension-catalog/healthcheck/)

- `healthcheck.config-details` (`@checkstack/healthcheck-common`): Slot for read-only metadata on a health-check configuration's detail/history view.
- `healthcheck.diagram` (`@checkstack/healthcheck-common`): Extension slot for custom health check diagrams.
- `healthcheck.editor.assignment-section` (`@checkstack/healthcheck-common`): A titled section a plugin adds to the per-system settings sheet of the check editor (e.g. "Anomaly exceptions").
- `healthcheck.editor.section` (`@checkstack/healthcheck-common`): A titled section a plugin adds to the check editor's "More" area (check level, e.g. "Anomaly defaults").
- `healthcheck.result-viewer` (`@checkstack/healthcheck-common`): Custom per-collector result viewers.
- `healthcheck.run-detail-extras` (`@checkstack/healthcheck-common`): Slot on the run detail panel (single-run view) for other plugins to add per-run actions or context - e.g. tracestream-frontend contributes a "View trace" jump when a collector recorded a `traceId` for the run (use `extractRunTraceIds` from this package to read them).

### [incident](/checkstack/developer-guide/reference/extension-catalog/incident/)

- `incident.actions` (`@checkstack/incident-common`): Buttons in the header of the incident page: something to do about this incident right now ("Alert the people on call").
- `incident.details` (`@checkstack/incident-common`): The end of the incident page, under the affected systems: who can manage the incident and other facts about it.

### [logstream](/checkstack/developer-guide/reference/extension-catalog/logstream/)

- `logstream.event-detail` (`@checkstack/logstream-common`): Slot inside the EXPANDED log-event row (Explore tab detail block).

### [maintenance](/checkstack/developer-guide/reference/extension-catalog/maintenance/)

- `maintenance.details` (`@checkstack/maintenance-common`): The end of the maintenance page, under the affected systems: who can manage the maintenance and other facts about it.

### [notification](/checkstack/developer-guide/reference/extension-catalog/notification/)

- `notification.follow-details` (`@checkstack/notification-common`): Extra controls for one alert type inside the Follow menu of one target type (anomaly's per-metric mute list on a system).
- `notification.subject-kind` (`@checkstack/notification-common`): Notification subject kinds contributed by the plugins that emit them.

### [problems](/checkstack/developer-guide/reference/extension-catalog/problems/)

- `problems.detail.actions` (`@checkstack/problems-common`): Actions in the problem page header, next to Follow (e.g. "Open incident" from incident-frontend).
- `problems.detail.notices` (`@checkstack/problems-common`): Short notes on the problem page about what did or did not happen for this problem (e.g. why on-call was not alerted).
- `problems.evidence` (`@checkstack/problems-common`): Evidence renderers on the problem page, one per kind.
- `problems.story-links` (`@checkstack/problems-common`): Resolvers of the links a problem story points at ("Where to look").

### [status-page](/checkstack/developer-guide/reference/extension-catalog/status-page/)

- `statuspage.builder.scope-source` (`@checkstack/status-page-common`): Contribution point for the status-page builder's scope pickers.
- `statuspage.public-event-detail` (`@checkstack/status-page-common`): A public detail page for one kind of item a status page widget links to. status-page owns the slot and the generic `/<kind>/<id>` route on both the in-app public page and the custom-domain bundle; the plugin that owns the item kind contributes the page (incident-frontend contributes `incident`, maintenance-frontend `maintenance`).
- `statuspage.widget-editor-part` (`@checkstack/status-page-common`): Renderers of widget editor parts.
- `statuspage.widget-renderer` (`@checkstack/status-page-common`): Frontend counterpart of the backend `statusWidgetTypeExtensionPoint`.

### [telemetry](/checkstack/developer-guide/reference/extension-catalog/telemetry/)

- `telemetry.create-stream` (`@checkstack/telemetry-common`): The "New log stream" dialog, for a page that needs a stream but does not own one (the source editor).
- `telemetry.signals-explorer.tab` (`@checkstack/telemetry-common`): One tab of the Signals explorer.
- `telemetry.stream-system-links` (`@checkstack/telemetry-common`): The "Linked systems" section of a stream's Settings tab (log, metric and trace streams).

### [tips](/checkstack/developer-guide/reference/extension-catalog/tips/)

- `tips.tour.chapters` (`@checkstack/tips-common`): Plugins contribute tour chapters here with `defineTourChapters` (the extension is `<pluginId>.tour`).

### [tracestream](/checkstack/developer-guide/reference/extension-catalog/tracestream/)

- `tracestream.trace-correlations` (`@checkstack/tracestream-common`): Slot on the trace detail view (below the waterfall) for OTHER signals to surface data correlated with the open trace - e.g. logstream-frontend contributes the log events sharing the trace id.

### [triage](/checkstack/developer-guide/reference/extension-catalog/triage/)

- `triage.home.group-actions` (`@checkstack/triage-common`): Extra actions of one system in Home's table, next to Acknowledge and Remind me later in the EXPANDED row.
- `triage.home.group-detail` (`@checkstack/triage-common`): Extra content at the bottom of an EXPANDED row of Home's table, below the system's issue list (a runbook link, a recent deploy, an on-call name).
- `triage.home.no-systems` (`@checkstack/triage-common`): What Home shows in place of the verdict before the first system exists.
- `triage.home.owner-assign` (`@checkstack/triage-common`): The "Assign" action next to "No owning team" in Home's owner column.
- `triage.home.summary` (`@checkstack/triage-common`): Extra items in the summary strip above Home's "Needs attention" table, after the Down / Degraded / Watch / Up counts.
- `triage.wall-link.environment-picker` (`@checkstack/triage-common`): The environment picker of the create-wall-link dialog.
- `triage.wall-link.view` (`@checkstack/triage-common`): Renders a non-Home wall link on the anonymous wall page, and supplies the dialog's target picker and the target's name.

### [voice](/checkstack/developer-guide/reference/extension-catalog/voice/)

- `voice.flow-node-editor` (`@checkstack/voice-common`): Frontend counterpart of the backend `flowNodeTypeExtensionPoint`.
