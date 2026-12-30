---
title: "Extension catalog: all backend extension points"
description: "Every backend extension point in Checkstack with its id, owning package and a one-line description, linked to the plugin page."
---

Every backend extension point, grouped by plugin. Each plugin heading links to the page with the full definition and a usage example. See the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for the overview.

### [ai-backend-api](/checkstack/developer-guide/reference/extension-catalog/ai-backend-api/)

- `ai.guidance` (`@checkstack/ai-backend-api`): Contribute a domain guidance section (how to use a plugin's AI tools well) to the chat prompt, MCP instructions and `ai.getGuidance`.
- `ai.scriptContext` (`@checkstack/ai-backend-api`): Contribute a script context (where a script lives, with its SDK module, env table and starter) so the AI assistant can ground and test scripts for it.
- `ai.skill` (`@checkstack/ai-backend-api`): Contribute a builtin AI skill, a reusable prompt template shown in the chat skill picker.
- `ai.systemScope` (`@checkstack/ai-backend-api`): Supply the access rules that gate acting on a scope kind (a catalog system), and the system deletions that remove its memories, so scoped AI memories can be authorized and cleaned up without ai-backend importing the catalog.
- `ai.tool` (`@checkstack/ai-backend-api`): Register a hand-authored AI tool (a curated composite beyond the tools projected automatically from contract `ai` metadata).

### [auth-backend-api](/checkstack/developer-guide/reference/extension-catalog/auth-backend-api/)

- `auth.applicationUsage` (`@checkstack/auth-backend-api`): Report what runs as an API application, so it is shown before one is deleted.
- `auth.linkCodeChannel` (`@checkstack/auth-backend-api`): Contribute the "deliver a link code to a user's confirmed channel" implementation (notification-backend does).
- `auth.strategy` (`@checkstack/auth-backend-api`): Contribute a sign-in method (email and password, an OAuth / OIDC provider, LDAP, SAML, a custom protocol).

### [automation-backend-api](/checkstack/developer-guide/reference/extension-catalog/automation-backend-api/)

- `automation.action` (`@checkstack/automation-backend-api`): Register an automation action, callable work the automation editor offers to operators.
- `automation.artifactType` (`@checkstack/automation-backend-api`): Register an artifact type, a typed payload that automation actions produce and consume.
- `automation.entity` (`@checkstack/automation-backend-api`): Define reactive entity kinds and subscribe to entity changes, the typed path to the automation engine's reactive state.
- `automation.filter` (`@checkstack/automation-backend-api`): Register a pure template filter usable in automation templates and conditions.
- `automation.outcome` (`@checkstack/automation-backend-api`): Register an outcome trigger / condition over a target of systems.
- `automation.targetProvider` (`@checkstack/automation-backend-api`): Register the provider of one automation target dimension.
- `automation.template` (`@checkstack/automation-backend-api`): Register a curated example-automation template operators can start from.
- `automation.trigger` (`@checkstack/automation-backend-api`): Register an automation trigger, an entry point that fires automations when its underlying event arrives.

### [backend-api](/checkstack/developer-guide/reference/extension-catalog/backend-api/)

- `ai.configRegistryValidator` (`@checkstack/backend-api`): Contribute the validator of a config registry your plugin owns.
- `cache.backend` (`@checkstack/backend-api`): Register a cache backend (in-memory, Redis, ...) that the cache manager can select.
- `core.publicHost` (`@checkstack/backend-api`): Register a resolver that maps a custom-domain Host header to a public surface (for example a status page).
- `core.publicPath` (`@checkstack/backend-api`): Declare a same-origin path prefix whose pages are public and render through the lean public bundle.
- `pluginmanager.installer` (`@checkstack/backend-api`): Register a plugin install source (a registry, an artifact store, ...) that the install UI offers next to npm, tarball upload and GitHub releases.
- `queue.backend` (`@checkstack/backend-api`): Register a queue backend (in-memory, BullMQ, ...) that the queue manager can select.

### [catalog-backend-api](/checkstack/developer-guide/reference/extension-catalog/catalog-backend-api/)

- `catalog.systemHub` (`@checkstack/catalog-backend-api`): Contribute a source to the system hub: the situation and recent-activity slices shown for a system.

### [command-backend-api](/checkstack/developer-guide/reference/extension-catalog/command-backend-api/)

- `command.searchProvider` (`@checkstack/command-backend-api`): Contribute command palette search results (entities, pages, settings) that the palette and the `command.findSettings` agent tool query.

### [dashboards-backend-api](/checkstack/developer-guide/reference/extension-catalog/dashboards-backend-api/)

- `dashboards.block` (`@checkstack/dashboards-backend-api`): Register a dashboard building block (a data source or widget) so AI agents can discover it and drafted dashboards are validated.

### [embed-backend-api](/checkstack/developer-guide/reference/extension-catalog/embed-backend-api/)

- `embed.entityLink` (`@checkstack/embed-backend-api`): Extension point so a host plugin can resolve its entity refs to subjects.
- `embed.widget` (`@checkstack/embed-backend-api`): Extension point so any plugin can contribute a widget to the embed platform.

### [gitops-backend-api](/checkstack/developer-guide/reference/extension-catalog/gitops-backend-api/)

- `gitops.entityKind` (`@checkstack/gitops-backend-api`): Extension point for entity kinds.
- `gitops.providerType` (`@checkstack/gitops-backend-api`): Register a repository provider type (config form and scraper) with GitOps.

### [healthcheck-backend-api](/checkstack/developer-guide/reference/extension-catalog/healthcheck-backend-api/)

- `healthcheck.collector` (`@checkstack/healthcheck-backend-api`): Register a health-check collector, an extra metric probe that runs inside a check's transport.
- `healthcheck.strategy` (`@checkstack/healthcheck-backend-api`): Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...) with its config schema and transport.
- `healthcheck.template` (`@checkstack/healthcheck-backend-api`): Add templates to a health-check strategy another plugin owns.

### [integration-backend-api](/checkstack/developer-guide/reference/extension-catalog/integration-backend-api/)

- `integration.connectionUsage` (`@checkstack/integration-backend-api`): Report what uses an integration connection, so it is shown before one is deleted.
- `integration.provider` (`@checkstack/integration-backend-api`): Register an integration provider: connection metadata, dropdown resolvers and a connection test.

### [notification-backend-api](/checkstack/developer-guide/reference/extension-catalog/notification-backend-api/)

- `notification.acknowledgeAction` (`@checkstack/notification-backend-api`): Register an acknowledge action a notification can offer as a button, executed as the clicking user.
- `notification.audience` (`@checkstack/notification-backend-api`): Register an audience sink that receives the resolved audience of a notification.
- `notification.follow` (`@checkstack/notification-backend-api`): Make a plugin's resources followable and its notifications reach their followers.
- `notification.resourceAccess` (`@checkstack/notification-backend-api`): Register a resolver that decides who may receive or follow notifications about a plugin's resource type.
- `notification.strategy` (`@checkstack/notification-backend-api`): Register a notification delivery strategy (email, chat, push, ...).

### [oncall-backend-api](/checkstack/developer-guide/reference/extension-catalog/oncall-backend-api/)

- `oncall.pagingSyncProvider` (`@checkstack/oncall-backend-api`): Contribute a provider that sends on-call alerts to an external incident system.
- `oncall.scheduleProvider` (`@checkstack/oncall-backend-api`): Contribute an on-call schedule provider.

### [outbound-proxy-backend-api](/checkstack/developer-guide/reference/extension-catalog/outbound-proxy-backend-api/)

- `outbound-proxy.pinnedArtifact` (`@checkstack/outbound-proxy-backend-api`): Features describe the artifacts they pin, so an admin can export one offline bundle (manifest + download script) for an air-gapped install.

### [problems-backend-api](/checkstack/developer-guide/reference/extension-catalog/problems-backend-api/)

- `problems.kind` (`@checkstack/problems-backend-api`): Register problem kinds.
- `problems.linkType` (`@checkstack/problems-backend-api`): Register problem link types.
- `problems.muteSource` (`@checkstack/problems-backend-api`): Register problem mute sources.

### [satellite-backend-api](/checkstack/developer-guide/reference/extension-catalog/satellite-backend-api/)

- `satellite.capability` (`@checkstack/satellite-backend-api`): Register a satellite capability handler that ingests the telemetry a satellite forwards for one `kind` and builds the config pushed back to it.

### [secrets-backend-api](/checkstack/developer-guide/reference/extension-catalog/secrets-backend-api/)

- `secrets.backend` (`@checkstack/secrets-backend-api`): Register a secret backend (built-in encrypted store, Vault, ...) that resolves secret values.
- `secrets.reference` (`@checkstack/secrets-backend-api`): Report the `${{ secrets.NAME }}` references a plugin stores, so secret usage can be listed and checked before deletion.

### [status-page-backend-api](/checkstack/developer-guide/reference/extension-catalog/status-page-backend-api/)

- `statuspage.widgetType` (`@checkstack/status-page-backend-api`): Register a status page widget type owned by a domain plugin.

### [storage-backend-api](/checkstack/developer-guide/reference/extension-catalog/storage-backend-api/)

- `storage.adapter` (`@checkstack/storage-backend-api`): Contribute a storage adapter (S3-compatible storage, a local folder, Postgres, ...).

### [telemetry-backend-api](/checkstack/developer-guide/reference/extension-catalog/telemetry-backend-api/)

- `telemetry.deriveTap` (`@checkstack/telemetry-backend-api`): Connect a signal's post-flush record tap to the platform's derive dispatcher so derive sources can read it.
- `telemetry.sink` (`@checkstack/telemetry-backend-api`): Register the sink a signal-owning plugin uses to store ingested telemetry records.
- `telemetry.source` (`@checkstack/telemetry-backend-api`): Register a telemetry source type (a way to pull or receive telemetry from an external system).

### [tips-backend-api](/checkstack/developer-guide/reference/extension-catalog/tips-backend-api/)

- `tips.tourChapter` (`@checkstack/tips-backend-api`): Contribute welcome-tour chapters so the assistant can list and explain them.

### [triage-backend-api](/checkstack/developer-guide/reference/extension-catalog/triage-backend-api/)

- `triage.acknowledge` (`@checkstack/triage-backend-api`): The handle a domain plugin uses to acknowledge on Home for a user, so it needs no host-level impersonation service.
- `triage.coverageGap` (`@checkstack/triage-backend-api`): Contribute a coverage gap to Home ("without owning team", "without checks").
- `triage.issueSource` (`@checkstack/triage-backend-api`): Contribute a source of current issues to triage, read for all systems and gated per source.
- `triage.responder` (`@checkstack/triage-backend-api`): Supply the person handling each system's open problems, shown next to the owner team on Home.
- `triage.scope` (`@checkstack/triage-backend-api`): Contribute a Home scope (the switch above the issue table).
- `triage.taskSource` (`@checkstack/triage-backend-api`): Contribute a source of per-principal "My tasks" to triage.
- `triage.timeline` (`@checkstack/triage-backend-api`): Contribute per-system status strips (run history, maintenance windows) to the triage wall screen.
- `triage.wallView` (`@checkstack/triage-backend-api`): Contribute a wall-screen view that triage can render and share through a wall link.

### [updates-backend-api](/checkstack/developer-guide/reference/extension-catalog/updates-backend-api/)

- `updates.upgradeNotice` (`@checkstack/updates-backend-api`): Tell administrators what an upgrade changed.

### [usage-reporting-backend-api](/checkstack/developer-guide/reference/extension-catalog/usage-reporting-backend-api/)

- `usage-reporting.metric` (`@checkstack/usage-reporting-backend-api`): Contribute usage metrics (sizes, gauges, counters) to opt-in usage reporting.

### [voice-backend-api](/checkstack/developer-guide/reference/extension-catalog/voice-backend-api/)

- `voice.callConversation` (`@checkstack/voice-backend-api`): Contribute the assistant that writes assistant-composed call texts and understands spoken replies.
- `voice.flowNodeType` (`@checkstack/voice-backend-api`): Contribute a node type that call flows can use: its configuration, ports, compile and run behavior.
- `voice.provider` (`@checkstack/voice-backend-api`): Contribute a phone provider (SIP, Twilio, ...) that places phone calls and reports what happens on them.
- `voice.speechLibrary` (`@checkstack/voice-backend-api`): Contribute a text-to-speech or speech-to-text engine to the speech library.
- `voice.speechToText` (`@checkstack/voice-backend-api`): Contribute a speech-to-text engine that turns a caller's spoken answer into text.
- `voice.ttsEngine` (`@checkstack/voice-backend-api`): Contribute a text-to-speech engine that turns call prompts into telephony audio.
