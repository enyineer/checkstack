---
title: "Integration providers"
description: "Create an integration provider: a connection schema, a connection test and option resolvers that automation actions use."
---

An **integration provider** describes one kind of external system (Jira, Microsoft Teams, Webex, ...). It owns the connection schema that operators fill in under **Settings > Organization > Integrations**, an optional connection test, and optional option resolvers for cascading dropdowns. A provider does not send anything itself: the automation actions of the same plugin read a connection and call the external system (see [Integration system](/checkstack/developer-guide/backend/integrations/system/)).

## Provider interface

The interface lives in [`core/integration-backend/src/provider-types.ts`](https://github.com/enyineer/checkstack/blob/main/core/integration-backend/src/provider-types.ts):

```ts
interface IntegrationProvider<TConnection = undefined>
  extends Omit<RegistryDefinition<TConnection>, "config"> {
  // From RegistryDefinition: id, label, description?, icon?

  /** Site-wide connection config (schema, version, migrations). */
  config?: Versioned<TConnection>;

  /** Setup help shown on the provider's connections page. */
  documentation?: ProviderDocumentation;

  /** Called when an operator clicks "Test connection". */
  testConnection?(config: TConnection): Promise<TestConnectionResult>;

  /** Options for `x-options-resolver` fields in action config forms. */
  getConnectionOptions?(
    params: GetConnectionOptionsParams<TConnection>,
  ): Promise<ConnectionOption[]>;
}

interface TestConnectionResult {
  success: boolean;
  message?: string;
}

interface ProviderDocumentation {
  setupGuide?: string; // markdown
  examplePayload?: string; // JSON string
  headers?: Array<{ name: string; description: string }>;
  externalDocsUrl?: string;
}

interface ConnectionOption {
  value: string;
  label: string;
  description?: string;
}
```

The `id` is local; the registry namespaces it to `{pluginId}.{id}` (the provider's qualified id).

## Creating a provider plugin

### Define the connection schema

Use zod with the config helpers from `@checkstack/backend-api`. Credential fields MUST use `secret({ id })`: a provider's `config` is boot-validated, and a secret field without a stable `id` fails registration. The value is stored through the secrets service and never returned by the read procedures.

```ts
// src/provider.ts
import { z } from "zod";
import { configString, secret } from "@checkstack/backend-api";

export const MyServiceConnectionConfigSchema = z.object({
  baseUrl: configString({}).url().max(2048).describe("Service API URL"),
  email: configString({}).email().max(320).describe("User email"),
  apiToken: secret({ id: "apiToken" }).max(4096).describe("API token"),
});

export type MyServiceConnectionConfig = z.infer<
  typeof MyServiceConnectionConfigSchema
>;
```

### Implement the provider

```ts
// src/provider.ts (continued)
import { Versioned } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import type {
  IntegrationProvider,
  TestConnectionResult,
} from "@checkstack/integration-backend";

export const MYSERVICE_PROVIDER_LOCAL_ID = "myservice";

export const myServiceProvider: IntegrationProvider<MyServiceConnectionConfig> = {
  id: MYSERVICE_PROVIDER_LOCAL_ID,
  label: "My service",
  description: "Create tickets in My Service",
  icon: "Ticket",

  config: new Versioned({
    version: 1,
    schema: MyServiceConnectionConfigSchema,
  }),

  documentation: {
    setupGuide: "Create an API token under **Profile > Tokens** and paste it here.",
    externalDocsUrl: "https://docs.example.com/api",
  },

  async testConnection(config): Promise<TestConnectionResult> {
    try {
      const response = await fetch(`${config.baseUrl}/health`, {
        headers: { Authorization: `Bearer ${config.apiToken}` },
        signal: AbortSignal.timeout(5_000),
      });
      return response.ok
        ? { success: true, message: "Connection successful" }
        : { success: false, message: `Server returned ${response.status}` };
    } catch (error) {
      return { success: false, message: extractErrorMessage(error) };
    }
  },
};
```

Export ONE provider object and reuse it everywhere: connection reads pass this same object (see [Reading a connection from an action](#reading-a-connection-from-an-action)).

### Register the provider

Register it from `init` through `integrationProviderExtensionPoint`, next to the automation actions that use it:

```ts
// src/index.ts
import { createBackendPlugin } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend";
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

A failed test may return the raw text of the error. The platform turns a system code (`getaddrinfo ENOTFOUND jira.example.com`) into a sentence ("Could not resolve host "jira.example.com".") and keeps the raw text under `details`.

The extension point erases each provider at the registry boundary with `defineIntegrationProvider`, which wraps `testConnection` and `getConnectionOptions` so they receive configs parsed through the provider's schema. Call `defineIntegrationProvider` yourself only to register into a registry directly in a test.

## Dynamic options for action config forms

Action config fields can fetch their options from the external system through the provider.

### Declaring resolver fields

Use `configString()` with `x-options-resolver` metadata in the ACTION's config schema:

```ts
// Resolver names as constants, shared by the schema and the provider.
export const RESOLVERS = {
  CONNECTION_OPTIONS: "connectionOptions",
  PROJECT_OPTIONS: "projectOptions",
  ISSUE_TYPE_OPTIONS: "issueTypeOptions",
  FIELD_OPTIONS: "fieldOptions",
} as const;

export const createTicketConfigSchema = z.object({
  // Connection picker: the editor lists the provider's connections.
  connectionId: configString({
    "x-options-resolver": RESOLVERS.CONNECTION_OPTIONS,
  }).describe("Connection"),

  projectKey: configString({
    "x-options-resolver": RESOLVERS.PROJECT_OPTIONS,
    "x-depends-on": ["connectionId"],
  }).describe("Project"),

  // Refetched when projectKey changes.
  issueTypeId: configString({
    "x-options-resolver": RESOLVERS.ISSUE_TYPE_OPTIONS,
    "x-depends-on": ["connectionId", "projectKey"],
  }).describe("Issue type"),

  // Searchable dropdown for long option lists.
  fieldKey: configString({
    "x-options-resolver": RESOLVERS.FIELD_OPTIONS,
    "x-depends-on": ["connectionId", "projectKey", "issueTypeId"],
    "x-searchable": true,
  }).describe("Field"),
});
```

- `x-depends-on` lists the fields whose change refetches the options; other form changes do not trigger a call.
- `x-searchable: true` renders a search input inside the dropdown panel.

### Implementing `getConnectionOptions`

```ts
import type {
  ConnectionOption,
  GetConnectionOptionsParams,
} from "@checkstack/integration-backend";

// Inside the myServiceProvider object:
async getConnectionOptions(
  params: GetConnectionOptionsParams<MyServiceConnectionConfig>,
): Promise<ConnectionOption[]> {
  const { connectionId, resolverName, context, getConnectionWithCredentials, logger } =
    params;

  // A connection of THIS provider, its config parsed through the connection
  // schema and typed from it. `undefined` when the id is unknown or belongs
  // to another provider.
  const connection = await getConnectionWithCredentials(connectionId);
  if (!connection) {
    return [];
  }

  const client = createMyServiceClient({ config: connection.config });

  switch (resolverName) {
    case RESOLVERS.PROJECT_OPTIONS: {
      const projects = await client.getProjects();
      return projects.map((p) => ({ value: p.key, label: `${p.name} (${p.key})` }));
    }
    case RESOLVERS.ISSUE_TYPE_OPTIONS: {
      const projectKey = context.projectKey;
      if (typeof projectKey !== "string" || projectKey.length === 0) {
        return [];
      }
      const issueTypes = await client.getIssueTypes({ projectKey });
      return issueTypes.map((t) => ({ value: t.id, label: t.name }));
    }
    default: {
      logger.warn(`Unknown resolver: ${resolverName}`);
      return [];
    }
  }
},
```

`createMyServiceClient` stands for your own API client module (Jira's is [`jira-client.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/integration-jira-backend/src/jira-client.ts)).

### How the editor resolves options

An action opts into the connection picker by setting `connectionProviderId` to the provider's qualified id:

```ts
import { defineAction } from "@checkstack/automation-backend-api";
import { Versioned } from "@checkstack/backend-api";
import { pluginMetadata } from "@checkstack/integration-myservice-common";

// Derived from the plugin's own metadata, so it matches the `qualifiedId`
// the provider registry assigns.
export const MYSERVICE_PROVIDER_QUALIFIED_ID =
  `${pluginMetadata.pluginId}.${MYSERVICE_PROVIDER_LOCAL_ID}` as const;

const createTicket = defineAction({
  id: "create_ticket",
  label: "Create ticket",
  connectionProviderId: MYSERVICE_PROVIDER_QUALIFIED_ID,
  config: new Versioned({ version: 1, schema: createTicketConfigSchema }),
  // execute, dryRun, ...
});
```

The automation editor's bridge (`useConnectionOptionResolvers`) then resolves the fields for that provider:

- the `connectionOptions` resolver lists the provider's connections via the `listConnections` procedure (no connection is selected yet);
- every other resolver name goes to the `getConnectionOptions` procedure for the selected `connectionId`, with the live form values as `context`, and the backend forwards it to the provider's `getConnectionOptions`.

## Reading a connection from an action

An action reads its connection with `connectionStore.getConnectionForProvider`. Pass the SAME provider object you registered: the store finds the registered provider by identity, checks that the connection belongs to it, and parses the stored config through the provider's versioned schema. The config type is inferred from that schema, so reading a field the schema does not declare is a compile error.

```ts
import { connectionStoreRef } from "@checkstack/integration-backend";
import { myServiceProvider } from "./provider";

// Inside defineAction({ ... }):
execute: async ({ config, getService }) => {
  const connectionStore = await getService(connectionStoreRef);
  const connection = await connectionStore.getConnectionForProvider({
    provider: myServiceProvider,
    connectionId: config.connectionId,
  });
  if (!connection) {
    return { success: false, error: `Connection not found: ${config.connectionId}` };
  }
  // connection.config: MyServiceConnectionConfig, parsed, credentials resolved
  return createTicket({ config: connection.config, projectKey: config.projectKey });
},
```

Resolve `connectionStoreRef` inside `execute` (and `dryRun`) rather than at registration: integration-backend registers that service in its own `init`, so your plugin's `init` cannot depend on it.

> [!IMPORTANT]
> Never cast `connection.config` to a hand-written type. A stored config that no longer matches the schema throws `ConnectionConfigInvalidError` (field paths only, never values) instead of reaching your code malformed. `getConnectionWithCredentials` on the store is for platform code that handles every provider generically (masking, secret reporting).

## Best practices

1. Use `secret({ id })` for every credential: API keys, tokens, passwords.
2. Bound every string field (`.max(...)`) so a stored config cannot grow without limit.
3. Implement `testConnection` so operators can validate a connection before an automation depends on it.
4. Return `[]` from `getConnectionOptions` when a dependent field is not filled in yet, instead of throwing.
5. Evolve the connection schema with a new `Versioned` version and a `migrationChain`; never change a released version in place.

## Testing providers

Test `testConnection` and `getConnectionOptions` directly with a mocked `fetch`:

```ts
import { describe, it, expect, spyOn } from "bun:test";
import { myServiceProvider } from "./provider";

describe("myServiceProvider.testConnection", () => {
  it("reports success for a healthy endpoint", async () => {
    const mockFetch = spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("ok", { status: 200 }),
    );
    try {
      const result = await myServiceProvider.testConnection?.({
        baseUrl: "https://api.example.com",
        email: "ops@example.com",
        apiToken: "token",
      });
      expect(result?.success).toBe(true);
    } finally {
      mockFetch.mockRestore();
    }
  });
});
```

## Reference implementation

The Jira plugin is a complete provider with connection migrations, a connection test and cascading option resolvers:

- [`integration-jira-backend/src/provider.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/integration-jira-backend/src/provider.ts): the provider and `getConnectionOptions`
- [`integration-jira-backend/src/automations.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/integration-jira-backend/src/automations.ts): actions that read the connection with `getConnectionForProvider`
- [`integration-jira-backend/src/jira-client.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/integration-jira-backend/src/jira-client.ts): the API client the resolvers use

## AI agents

Agents create connections with `integration.createConnection` after reading `integration.listProviders`, which serves each provider's `connectionSchema`. The guidance section `integration.connections` ("Connecting services") lives in ai-backend's platform guidance (`core/ai-backend/src/platform-guidance.ts`) because integration-backend sits below ai-backend. It tells the agent to pick the provider from the live list, reuse a working connection instead of creating a duplicate, test with `integration.testProviderConnection` before saving, and ask the operator to type passwords and API tokens into the connection form themselves.
