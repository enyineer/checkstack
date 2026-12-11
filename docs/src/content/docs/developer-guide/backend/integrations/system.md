---
title: "Integration System"
description: "How integration providers and stored connections let automations deliver platform events to external systems such as webhooks, Jira, Teams and Webex."
---

The integration system connects Checkstack to external systems (webhooks, Jira, Microsoft Teams, Webex, custom scripts). It owns two things: the **providers** that know how to talk to an external system, and the **connections** (site-wide credentials and settings) an admin stores for them. Delivering an event is the job of the [automation platform](/checkstack/developer-guide/backend/automations/): a trigger fires on a platform event and an action contributed by the provider plugin sends it out through a connection.

## Architecture overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│                     Platform hooks and triggers                       │
│  (incident-backend, maintenance-backend, healthcheck-backend, etc.)  │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │ automation trigger fires
                                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│                        Automation engine                              │
│        (filters, conditions, retries, run history and audit)          │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │ runs an action of a provider plugin
                                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│              Provider action (webhook, Jira, Teams, ...)              │
│        reads its connection through `connectionStoreRef`              │
└──────────────────────────────────────────────────────────────────────┘
```

## Key concepts

### Integration providers

A **provider** describes one external system: its connection schema, an optional connection test, and the dropdown resolvers the automation editor uses in the provider's action config forms. Provider plugins register it through `integrationProviderExtensionPoint`.

### Connections

A **connection** is a stored, site-wide configuration of a provider (base URL, credentials). Inline credentials are extracted into encrypted internal secrets at rest; a `${{ secrets.NAME }}` reference resolves against the active secrets backend when an action runs. Admins manage connections under Settings, and action config forms pick one by id.

### Delivery is an automation action

A provider plugin contributes one or more automation actions (for example "Create Jira issue"; the generic "Send webhook" action needs no provider or connection) through `automationActionExtensionPoint`. The automation engine decides when they run and records every run, step and error in its run history, which is where you look for delivery results. Legacy webhook subscriptions are converted to automations once at boot (`core/automation-backend/src/migration/`).

## Flow: platform event to external delivery

1. **Event**: a domain plugin emits a hook (for example `incident.created`).
2. **Trigger**: every enabled automation whose trigger listens for that event is dispatched once across the cluster.
3. **Filters and conditions**: the engine evaluates the automation's filter and conditions against the event payload.
4. **Action**: the provider's action loads the selected connection (with credentials) from the connection store and calls the external system.
5. **Run history**: the run and each step's result or error are stored by the automation platform; a failed step follows the automation's retry and `continue_on_error` settings.

## Packages

| Package | Purpose |
|---------|---------|
| `integration-common` | Shared types, schemas, RPC contract |
| `integration-backend` | Provider registry, connection store, router |
| `integration-frontend` | Connections management UI |
| `integration-webhook-backend` | The "Send webhook" automation action (no connection needed) |
| `integration-jira-backend` | Jira provider, connections, actions and issue triggers |

## Quick start

Register a provider and its actions from your plugin's `init` (extension points are buffered, so order does not matter). An action reads the connection store lazily with `env.getService(connectionStoreRef)` inside `execute`, because integration-backend registers that service in its own `init`:

```typescript
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend";
import { automationActionExtensionPoint } from "@checkstack/automation-backend";
import { myProvider } from "./provider";
import { createMyActions } from "./actions";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async () => {
        env.getExtensionPoint(integrationProviderExtensionPoint).register(myProvider);
        const actions = env.getExtensionPoint(automationActionExtensionPoint);
        for (const action of createMyActions()) actions.register(action);
      },
    });
  },
});
```

## Related documentation

- [Provider implementation guide](/checkstack/developer-guide/backend/integrations/providers/)
- [Integration events](/checkstack/developer-guide/backend/integrations/events/)
- [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/)
- [Queue system](/checkstack/developer-guide/backend/queue-system/)
