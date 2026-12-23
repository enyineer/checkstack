---
title: "Integration system"
description: "How Checkstack reaches external systems: integration providers own connections, automation actions do the delivery."
---

The integration system manages **connections** to external systems (Jira, Microsoft Teams, Webex, ...). It does not deliver platform events by itself: delivery is the job of the [automation platform](/checkstack/developer-guide/backend/automations/). An automation's trigger reacts to a platform hook, and one of its actions (for example "Create Jira issue" or "Send webhook") calls the external system, using a connection the integration system stores.

## Architecture overview

```text
┌──────────────────────────────────────────────────────────────┐
│ Domain plugins (incident, maintenance, healthcheck, ...)      │
│ emit hooks                                                    │
└──────────────────────────────┬───────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ automation-backend                                            │
│ triggers match the hook, the engine runs the automation's    │
│ actions                                                       │
└──────────────────────────────┬───────────────────────────────┘
                               │ action reads a connection
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ integration-backend                                           │
│ provider registry + connection store (credentials resolved   │
│ through the secrets service)                                 │
└──────────────────────────────┬───────────────────────────────┘
                               │
                               ▼
                     External system (Jira, Teams, ...)
```

## Key concepts

### Integration providers

A **provider** describes one kind of external system: a versioned connection schema, optional setup documentation, an optional `testConnection` and an optional `getConnectionOptions` for the cascading dropdowns of action config forms. A provider does not deliver anything. Plugins register providers through `integrationProviderExtensionPoint`; see [Integration providers](/checkstack/developer-guide/backend/integrations/providers/).

### Connections

A **connection** is a stored instance of a provider's connection schema, for example one Jira site with its URL and API token. Operators manage them under **Settings > Organization > Integrations** (`/settings/integrations`). Credential fields declared with `secret({ id })` are stored through the secrets service and never returned in plaintext by the read procedures.

Other backends read connections through the `ConnectionStore` service (`connectionStoreRef`). A provider plugin reads its own connections with `getConnectionForProvider`, which parses the stored config through the provider's schema.

### Automation actions

The work of sending something to an external system lives in an automation action registered through `automationActionExtensionPoint` (see [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/)). An action that uses a connection sets `connectionProviderId` to the provider's qualified id, so the automation editor renders a connection picker and forwards the provider's option resolvers. Actions that need no stored connection (the generic webhook action and the shell and script actions) do not register a provider at all.

## Packages

| Package | Purpose |
|---------|---------|
| `integration-common` | Access rules, settings page descriptor, RPC contract for providers and connections |
| `integration-backend-api` | The contract provider plugins import: `integrationProviderExtensionPoint`, `connectionStoreRef`, `IntegrationProvider` |
| `integration-backend` | Provider registry, connection store, router |
| `integration-frontend` | Settings pages that list providers and manage their connections |
| `integration-jira-backend` | Jira provider, Jira actions and issue-lifecycle triggers |
| `integration-teams-backend`, `integration-webex-backend` | Teams and Webex providers and their message actions |
| `integration-webhook-backend` | The "Send webhook" automation action (no provider) |
| `integration-script-backend` | The "Run shell script" and "Run script (TypeScript)" automation actions (no provider) |

## Quick start

Register a provider and the action that uses it from the same plugin's `init`:

```ts
import { createBackendPlugin } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend-api";
import { automationActionExtensionPoint } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "@checkstack/integration-myservice-common";
import { myServiceProvider } from "./provider";
import { createMyServiceActions } from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env
          .getExtensionPoint(integrationProviderExtensionPoint)
          .register(myServiceProvider);

        const actions = env.getExtensionPoint(automationActionExtensionPoint);
        for (const action of createMyServiceActions()) {
          actions.register(action);
        }
      },
    });
  },
});
```

The Jira plugin is the reference implementation: [`plugins/integration-jira-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/integration-jira-backend/src/index.ts).

## Related documentation

- [Integration providers](/checkstack/developer-guide/backend/integrations/providers/)
- [Automation platform](/checkstack/developer-guide/backend/automations/)
- [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/)
- [Secrets](/checkstack/developer-guide/backend/secrets/)
