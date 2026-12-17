---
title: "Extension catalog"
description: "Every frontend slot and backend extension point in Checkstack: id, owning package, context or interface, and where to find a usage example."
---

Every place a plugin can plug into Checkstack. Frontend **slots** are filled with React components (`createSlotExtension`); backend **extension points** are filled in a plugin's `register(env)` (`env.getExtensionPoint(...)`). This catalog is generated from the source by `bun run generate:extension-catalog`, so it always matches the code. Each plugin has its own page with the full context or interface, the owning file and a usage example.

See [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) and [Backend plugins](/checkstack/developer-guide/backend/plugins/) for how plugins are structured.

## Frontend slots

### [about](/checkstack/developer-guide/reference/extension-catalog/about/)

- `plugin.about.sections` (`@checkstack/about-common`): Render slot for the platform "About Checkstack" page.

### [auth](/checkstack/developer-guide/reference/extension-catalog/auth/)

- `plugin.auth.team-detail.sections` (`@checkstack/auth-frontend`): Sections other plugins add to a team's page under Settings &gt; Teams and access, below its members (e.g. the team's notification channels).

### [automation](/checkstack/developer-guide/reference/extension-catalog/automation/)

- `automation.entity-links` (`@checkstack/automation-common`): Contribution point for showing entity references (artifact keys, run subjects) as named links on automation pages.

### [catalog](/checkstack/developer-guide/reference/extension-catalog/catalog/)

- `plugin.catalog.browse-data-boundary` (`@checkstack/catalog-common`): Optional platform contract for eliminating the catalog browse view's per-row N+1 fetches WITHOUT coupling catalog to any data provider.
- `plugin.catalog.browse-health` (`@checkstack/catalog-common`): Optional platform contract for surfacing bulk system-health data inline on the catalog browse view WITHOUT coupling catalog to any health provider.
- `plugin.catalog.system-actions` (`@checkstack/catalog-common`): Slot for adding actions to the catalog system configuration page.
- `plugin.catalog.system-actions-menu` (`@checkstack/catalog-common`): Header overflow actions and banner primary candidates ("Declare incident", "Open INC-208", "Add health check", ...).
- `plugin.catalog.system-bulk-actions` (`@checkstack/catalog-common`): Slot for adding BULK actions to the catalog systems management list, rendered in the multi-select action bar.
- `plugin.catalog.system-overview-cards` (`@checkstack/catalog-common`): Overview summary cards (heartbeat strips, SLO rulers, compact open-incident lists).
- `plugin.catalog.system-rail-sections` (`@checkstack/catalog-common`): Extra right-rail sections (e.g. a future on-call integration).
- `plugin.catalog.system-settings-sections` (`@checkstack/catalog-common`): Sections of the hub's Settings tab (ownership and access, assistant memory, notification follows, GitOps provenance, ...).
- `plugin.catalog.system-state-badges` (`@checkstack/catalog-common`): Slot for displaying system state badges.
- `plugin.catalog.system-tab-sections` (`@checkstack/catalog-common`): A section a second plugin adds to another plugin's (or a container) tab.
- `plugin.catalog.system-tabs` (`@checkstack/catalog-common`): One tab of the system hub: the component is the tab body.

### [dashboards](/checkstack/developer-guide/reference/extension-catalog/dashboards/)

- `dashboards.dataSource` (`@checkstack/dashboards-common`): Data sources plugins contribute to system dashboards.
- `dashboards.visualization` (`@checkstack/dashboards-common`): Contribute a panel visualization to dashboards.

### [frontend-api](/checkstack/developer-guide/reference/extension-catalog/frontend-api/)

- `core.home-section` (`@checkstack/frontend-api`): A section of the home page (`/`), in the top band (always shown, stacked by `order`) or the lower band (`band: "lower"`: one line while Home is red, hideable).
- `core.home.attention-insert` (`@checkstack/frontend-api`): One compact line (or nothing) between the verdict and "Needs attention".
- `core.home.top` (`@checkstack/frontend-api`): Content rendered at the top of Home (`/`), right under the page title and above the rest of the page.
- `core.home.verdict-warning` (`@checkstack/frontend-api`): Warning chips in the verdict bar (queue lag).
- `core.layout.app-status` (`@checkstack/frontend-api`): Headless slot mounted ONCE by the app shell.
- `core.layout.navbar.user-menu.items` (`@checkstack/frontend-api`): The user menu's single item slot, rendered below the profile header and its divider.
- `core.settings.shell` (`@checkstack/frontend-api`): The settings shell: ONE filler (contributed by `@checkstack/settings-frontend`) wraps every page under `/settings` with the section nav, search and page gate.
- `core.shell.breadcrumb.actions` (`@checkstack/frontend-api`): Small actions at the end of the shell's breadcrumb row (the navigation plugin's star toggle).
- `core.shell.headless` (`@checkstack/frontend-api`): Headless components mounted ONCE by the app shell (synchronizers, guards, registrars).
- `core.shell.ia-badge` (`@checkstack/frontend-api`): A live badge on a level-1 sidebar entry (e.g. open incidents).
- `core.shell.landing.stat` (`@checkstack/frontend-api`): A count on a shell landing page card (`/monitors`, `/explore`), e.g. "12 health checks".
- `core.shell.nav-item.decorator` (`@checkstack/frontend-api`): A small decoration (usually a status glyph) before a Starred / Recent entry that points at a resource.
- `core.shell.palette.results` (`@checkstack/frontend-api`): Headless sources of command palette rows that live on the client (the navigation plugin's Recent items).
- `core.shell.right-panel` (`@checkstack/frontend-api`): Page-aware right-hand panels (the Assistant).
- `core.shell.sidebar.top` (`@checkstack/frontend-api`): The band above the level-1 sidebar entries (Starred and Recent).
- `core.shell.topbar.actions` (`@checkstack/frontend-api`): Right-hand top bar actions: notification bell and account menu.
- `core.shell.topbar.scope` (`@checkstack/frontend-api`): Global scope controls the shell cannot own because a domain plugin owns the data (the environment picker is contributed by the catalog plugin).
- `core.shell.topbar.search` (`@checkstack/frontend-api`): The top bar's search entry (the command palette trigger).
- `dashboard` (`@checkstack/frontend-api`): Core layout slots - no context required
- `forms.field-renderer` (`@checkstack/frontend-api`): Plugins contribute renderers for field kinds the built-in set cannot express (and may override a built-in kind with a higher rank).
- `forms.options-resolver` (`@checkstack/frontend-api`): The ONE place a plugin supplies the options of a `field.options(ref)` field, whatever page the form is on (automation editor, health-check editor, settings).

### [healthcheck](/checkstack/developer-guide/reference/extension-catalog/healthcheck/)

- `healthcheck.diagram` (`@checkstack/healthcheck-frontend`): Extension slot for custom health check diagrams.
- `healthcheck.editor.assignment-section` (`@checkstack/healthcheck-common`): A titled section a plugin adds to the per-system settings sheet of the check editor (e.g. "Anomaly exceptions").
- `healthcheck.editor.section` (`@checkstack/healthcheck-common`): A titled section a plugin adds to the check editor's "More" area (check level, e.g. "Anomaly defaults").
- `plugin.healthcheck.config-details` (`@checkstack/healthcheck-common`): Slot for read-only metadata on a health-check configuration's detail/history view.
- `plugin.healthcheck.result-viewer` (`@checkstack/healthcheck-common`): Custom per-collector result viewers.
- `plugin.healthcheck.run-detail-extras` (`@checkstack/healthcheck-common`): Slot on the run detail panel (single-run view) for other plugins to add per-run actions or context - e.g. tracestream-frontend contributes a "View trace" jump when a collector recorded a `traceId` for the run (use `extractRunTraceIds` from this package to read them).

### [incident](/checkstack/developer-guide/reference/extension-catalog/incident/)

- `plugin.incident.details` (`@checkstack/incident-common`): Slot for extending incident detail views.

### [logstream](/checkstack/developer-guide/reference/extension-catalog/logstream/)

- `plugin.logstream.event-detail` (`@checkstack/logstream-common`): Slot inside the EXPANDED log-event row (Explore tab detail block).

### [maintenance](/checkstack/developer-guide/reference/extension-catalog/maintenance/)

- `plugin.maintenance.details` (`@checkstack/maintenance-common`): Slot for extending maintenance detail views.

### [notification](/checkstack/developer-guide/reference/extension-catalog/notification/)

- `notification.follow-details` (`@checkstack/notification-frontend`): Extra controls for one alert type inside the Follow menu of one target type (anomaly's per-metric mute list on a system).
- `notification.subject-kind` (`@checkstack/notification-frontend`): Notification subject kinds contributed by the plugins that emit them.

### [problems](/checkstack/developer-guide/reference/extension-catalog/problems/)

- `problems.detail.actions` (`@checkstack/problems-common`): Actions in the problem page header, next to Follow (e.g. "Open incident" from incident-frontend).
- `problems.evidence` (`@checkstack/problems-common`): Evidence renderers on the problem page, one per kind.

### [status-page](/checkstack/developer-guide/reference/extension-catalog/status-page/)

- `statuspage.builder.scope-source` (`@checkstack/status-page-common`): Contribution point for the status-page builder's scope pickers.
- `statuspage.widgetEditorPart` (`@checkstack/status-page-common`): Renderers of widget editor parts.
- `statuspage.widgetRenderer` (`@checkstack/status-page-common`): Frontend counterpart of the backend `statusWidgetTypeExtensionPoint`.

### [telemetry](/checkstack/developer-guide/reference/extension-catalog/telemetry/)

- `plugin.telemetry.signals-explorer.tab` (`@checkstack/telemetry-common`): One tab of the Signals explorer.
- `plugin.telemetry.stream-system-links` (`@checkstack/telemetry-common`): The "Linked systems" section of a stream's Settings tab (log, metric and trace streams).

### [tips](/checkstack/developer-guide/reference/extension-catalog/tips/)

- `tips.tour.chapters` (`@checkstack/tips-common`): Plugins contribute tour chapters here by declaring `tour: { contribution, stepDone? }` on `createFrontendPlugin` (the extension, `<pluginId>.tour`, is built for them).

### [tracestream](/checkstack/developer-guide/reference/extension-catalog/tracestream/)

- `plugin.tracestream.trace-correlations` (`@checkstack/tracestream-common`): Slot on the trace detail view (below the waterfall) for OTHER signals to surface data correlated with the open trace - e.g. logstream-frontend contributes the log events sharing the trace id.

### [triage](/checkstack/developer-guide/reference/extension-catalog/triage/)

- `triage.home.groupActions` (`@checkstack/triage-common`): Extra actions of one system in Home's table, next to Acknowledge and Snooze in the EXPANDED row.
- `triage.home.groupDetail` (`@checkstack/triage-common`): Extra content at the bottom of an EXPANDED row of Home's table, below the system's issue list (a runbook link, a recent deploy, an on-call name).
- `triage.home.ownerAssign` (`@checkstack/triage-common`): The "Assign" action next to "No owner" in Home's owner column.
- `triage.home.summary` (`@checkstack/triage-common`): Extra items in the summary strip above Home's "Needs attention" table, after the Down / Degraded / Watch / Up counts.
- `triage.wallLink.environmentPicker` (`@checkstack/triage-common`): The environment picker of the create-wall-link dialog.
- `triage.wallLink.view` (`@checkstack/triage-common`): Renders a non-Home wall link on the anonymous wall page, and supplies the dialog's target picker.

## Backend extension points

### [ai](/checkstack/developer-guide/reference/extension-catalog/ai/)

- `ai.guidance` (`@checkstack/ai-backend`): Contribute a domain guidance section (how to use a plugin's AI tools well) to the chat prompt, MCP instructions and `ai.getGuidance`.
- `ai.skill` (`@checkstack/ai-backend`): Contribute a builtin AI skill, a reusable prompt template shown in the chat skill picker.
- `ai.systemScope` (`@checkstack/ai-backend`): Supply the access rules that gate acting on a system, and the system deletions that remove its memories, so system-scoped AI memories can be authorized and cleaned up without ai-backend importing the catalog.
- `ai.tool` (`@checkstack/ai-backend`): Register a hand-authored AI tool (a curated composite beyond the tools projected automatically from contract `ai` metadata).

### [auth](/checkstack/developer-guide/reference/extension-catalog/auth/)

- `auth.linkCodeChannel` (`@checkstack/auth-backend`): Contribute the "deliver a link code to a user's confirmed channel" implementation (notification-backend does).
- `auth.strategy` (`@checkstack/auth-backend`): Register an authentication strategy (credential, OAuth, SAML, ...) with the better-auth instance.

### [automation](/checkstack/developer-guide/reference/extension-catalog/automation/)

- `automation.action` (`@checkstack/automation-backend`): Register an automation action, callable work the automation editor offers to operators.
- `automation.artifactType` (`@checkstack/automation-backend`): Register an artifact type, a typed payload that automation actions produce and consume.
- `automation.entity` (`@checkstack/automation-backend`): Define reactive entity kinds and subscribe to entity changes, the typed path to the automation engine's reactive state.
- `automation.filter` (`@checkstack/automation-backend`): Register a pure template filter usable in automation templates and conditions.
- `automation.healthState` (`@checkstack/automation-backend`): Supply the live health state that the automation sensing layer reads, so automation-backend needs no health-check import.
- `automation.outcome` (`@checkstack/automation-backend`): Register an outcome trigger / condition over a target of systems.
- `automation.targetProvider` (`@checkstack/automation-backend`): Register the provider of one automation target dimension.
- `automation.template` (`@checkstack/automation-backend`): Register a curated example-automation template operators can start from.
- `automation.trigger` (`@checkstack/automation-backend`): Register an automation trigger, an entry point that fires automations when its underlying event arrives.

### [backend-api](/checkstack/developer-guide/reference/extension-catalog/backend-api/)

- `ai.configRegistryValidator` (`@checkstack/backend-api`): Contribute the validator of a config registry your plugin owns.
- `cache.backend` (`@checkstack/backend-api`): Register a cache backend (in-memory, Redis, ...) that the cache manager can select.
- `core.publicHost` (`@checkstack/backend-api`): Register a resolver that maps a custom-domain Host header to a public surface (for example a status page).
- `core.publicPath` (`@checkstack/backend-api`): Declare a same-origin path prefix whose pages are public and render through the lean public bundle.
- `healthcheck.collector` (`@checkstack/backend-api`): Register a health-check collector, an extra metric probe that runs inside a check's transport.
- `healthcheck.strategy` (`@checkstack/backend-api`): Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...) with its config schema and transport.
- `notification.acknowledgeAction` (`@checkstack/backend-api`): Register an acknowledge action a notification can offer as a button, executed as the clicking user.
- `notification.resourceAccess` (`@checkstack/backend-api`): Register a resolver that decides who may receive or follow notifications about a plugin's resource type.
- `queue.backend` (`@checkstack/backend-api`): Register a queue backend (in-memory, BullMQ, ...) that the queue manager can select.

### [catalog-backend-api](/checkstack/developer-guide/reference/extension-catalog/catalog-backend-api/)

- `catalog.systemHub` (`@checkstack/catalog-backend-api`): Contribute a source to the system hub: the situation and recent-activity slices shown for a system.

### [command](/checkstack/developer-guide/reference/extension-catalog/command/)

- `command.searchProvider` (`@checkstack/command-backend`): Contribute commands, search results and settings pages to the command palette and the `command.findSettings` agent tool.

### [dashboards-backend-api](/checkstack/developer-guide/reference/extension-catalog/dashboards-backend-api/)

- `dashboards.block` (`@checkstack/dashboards-backend-api`): Register a dashboard building block (a data source or widget) so AI agents can discover it and drafted dashboards are validated.

### [embed](/checkstack/developer-guide/reference/extension-catalog/embed/)

- `embed.entityLink` (`@checkstack/embed-backend`): Extension point so a host plugin can resolve its entity refs to systems.
- `embed.widget` (`@checkstack/embed-backend`): Extension point so any plugin can contribute a widget to the embed platform.

### [gitops](/checkstack/developer-guide/reference/extension-catalog/gitops/)

- `gitops.entityKind` (`@checkstack/gitops-backend`): Extension point for the Entity Kind Registry.
- `gitops.providerType` (`@checkstack/gitops-backend`): Register a repository provider type (its config form and scraper) with GitOps.

### [integration](/checkstack/developer-guide/reference/extension-catalog/integration/)

- `integration.provider` (`@checkstack/integration-backend`): Register an integration provider: connection metadata, dropdown resolvers and a connection test.

### [notification](/checkstack/developer-guide/reference/extension-catalog/notification/)

- `notification.audience` (`@checkstack/notification-backend`): Register an audience sink that receives the resolved audience of a notification.
- `notification.follow` (`@checkstack/notification-backend`): Make a plugin's resources followable and its notifications reach their followers.
- `notification.strategy` (`@checkstack/notification-backend`): Register a notification delivery strategy (email, chat, push, ...).

### [problems](/checkstack/developer-guide/reference/extension-catalog/problems/)

- `problems.kinds` (`@checkstack/problems-backend`): Register problem kinds, link types and mute sources.

### [satellite](/checkstack/developer-guide/reference/extension-catalog/satellite/)

- `satellite.capability` (`@checkstack/satellite-backend`): Register a satellite capability handler that ingests the telemetry a satellite forwards for one `kind` and builds the config pushed back to it.
- `satellite.checkBridge` (`@checkstack/satellite-backend`): Supply the bridge that hands health-check assignments to satellites and ingests their results.

### [script-packages](/checkstack/developer-guide/reference/extension-catalog/script-packages/)

- `script-packages.blobStore` (`@checkstack/script-packages-backend`): Register a blob store backend that holds installed script package bytes.

### [secrets](/checkstack/developer-guide/reference/extension-catalog/secrets/)

- `secrets.backend` (`@checkstack/secrets-backend`): Register a secret backend (built-in encrypted store, Vault, ...) that resolves secret values.
- `secrets.reference` (`@checkstack/secrets-backend`): Report the `${{ secrets.NAME }}` references a plugin stores, so secret usage can be listed and checked before deletion.

### [status-page](/checkstack/developer-guide/reference/extension-catalog/status-page/)

- `status-page.systemDeletion` (`@checkstack/status-page-backend`): Supply the system deletions that strip a deleted system from email subscribers' filters, without status-page-backend importing the catalog.
- `statuspage.widgetType` (`@checkstack/status-page-backend`): Register a status page widget type owned by a domain plugin.

### [telemetry](/checkstack/developer-guide/reference/extension-catalog/telemetry/)

- `telemetry.deriveTap` (`@checkstack/telemetry-backend`): Connect a signal's post-flush record tap to the platform's derive dispatcher so derive sources can read it.
- `telemetry.sink` (`@checkstack/telemetry-backend`): Register the sink a signal-owning plugin uses to store ingested telemetry records.
- `telemetry.source` (`@checkstack/telemetry-backend`): Register a telemetry source type (a way to pull or receive telemetry from an external system).

### [tips](/checkstack/developer-guide/reference/extension-catalog/tips/)

- `tips.tourChapters` (`@checkstack/tips-backend`): Contribute welcome-tour chapters so the assistant can list and explain them.

### [triage](/checkstack/developer-guide/reference/extension-catalog/triage/)

- `triage.homeCoverageGap` (`@checkstack/triage-backend`): Contribute a coverage gap to Home ("without owner", "without checks").
- `triage.issues` (`@checkstack/triage-backend`): Contribute a source of current issues to triage, read for all systems and gated per source.
- `triage.scope` (`@checkstack/triage-backend`): Supply the system scope and directory triage uses to resolve which systems a principal sees.
- `triage.tasks` (`@checkstack/triage-backend`): Contribute a source of per-principal "My tasks" to triage.
- `triage.timeline` (`@checkstack/triage-backend`): Contribute per-system status strips (run history, maintenance windows) to the triage wall screen.
- `triage.wallView` (`@checkstack/triage-backend`): Contribute a wall-screen view that triage can render and share through a wall link.

### [usage-reporting](/checkstack/developer-guide/reference/extension-catalog/usage-reporting/)

- `usage-reporting.metric` (`@checkstack/usage-reporting-backend`): Contribute usage metrics (sizes, gauges, counters) to opt-in usage reporting.
