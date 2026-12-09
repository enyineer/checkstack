import { z } from "zod";
import { integrationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  createClientDefinition,
  proc,
} from "@checkstack/common";
import {
  IntegrationProviderInfoSchema,
  TestConnectionResultSchema,
  ProviderConnectionRedactedSchema,
  ConnectionSummarySchema,
  CreateConnectionInputSchema,
  UpdateConnectionInputSchema,
  GetConnectionOptionsInputSchema,
  ConnectionOptionSchema,
} from "./schemas";

/**
 * Integration RPC contract, scoped to connection management. The
 * connection store is what the Automation editor uses to pick a connection
 * for provider-bound actions.
 */
export const integrationContract = {
  // ==========================================================================
  // PROVIDER DISCOVERY (Admin only)
  // ==========================================================================

  /** List all registered integration providers (connection-capable plugins) */
  listProviders: proc({
    ai: {
      effect: "read",
      description:
        "List the registered integration providers (Jira, webhook, Teams and so on) that can have connections. Use the provider id with {{tool:integration.listConnections}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [integrationAccess.manage],
  }).output(z.array(IntegrationProviderInfoSchema)),

  /** Test a provider connection with given config */
  testProviderConnection: proc({
    ai: {
      effect: "read",
      description:
        "Try a provider connection config against the live provider without saving anything, and report whether it works. Find provider ids with {{tool:integration.listProviders}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(
      z.object({
        providerId: z
          .string()
          .min(1)
          .max(200)
          .describe("Qualified provider id from the provider list."),
        config: z
          .record(z.string(), z.unknown())
          .describe("Connection config to try, without saving it."),
      })
    )
    .output(TestConnectionResultSchema),

  // ==========================================================================
  // CONNECTION MANAGEMENT (Admin only)
  // ==========================================================================

  /** List all connections for a provider */
  listConnections: proc({
    ai: {
      effect: "read",
      description:
        "List the saved connections of one provider with a redacted config preview (secret fields removed). Find provider ids with {{tool:integration.listProviders}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(
      z.object({
        providerId: z
          .string()
          .min(1)
          .max(200)
          .describe("Qualified provider id from the provider list."),
      }),
    )
    .output(z.array(ProviderConnectionRedactedSchema)),

  /**
   * List name-only connection summaries for a provider. Unlike
   * `listConnections` (admin-only, returns the redacted config preview), this
   * returns just `{ id, providerId, name }` and is callable by any
   * authenticated principal - so an automation author who is NOT an integration
   * admin can still discover which `connectionId` to wire into an integration
   * action. Carries no config or secrets.
   */
  listConnectionSummaries: proc({
    ai: {
      effect: "read",
      description:
        "List just the id and name of each connection of a provider, with no config. Use this to find the connectionId to wire into an integration action.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [integrationAccess.read],
  })
    .input(
      z.object({
        providerId: z
          .string()
          .min(1)
          .max(200)
          .describe("Qualified provider id from the provider list."),
      }),
    )
    .output(z.array(ConnectionSummarySchema)),

  /** Get a single connection (redacted) */
  getConnection: proc({
    ai: {
      effect: "read",
      description:
        "Get one saved connection with a redacted config preview (secret fields removed). Find connection ids with {{tool:integration.listConnections}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(
      z.object({
        id: z.string().min(1).max(200).describe("Id of the connection."),
      }),
    )
    .output(ProviderConnectionRedactedSchema),

  /** Create a new provider connection */
  createConnection: proc({
    ai: {
      effect: "mutate",
      description:
        "Create a provider connection from a config validated against the provider's schema. Find provider ids with {{tool:integration.listProviders}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(CreateConnectionInputSchema)
    .output(ProviderConnectionRedactedSchema),

  /** Update a provider connection */
  updateConnection: proc({
    ai: {
      effect: "mutate",
      description:
        "Update a connection's name or config. Secret fields that are omitted keep their stored value. Find connection ids with {{tool:integration.listConnections}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateConnectionInputSchema)
    .output(ProviderConnectionRedactedSchema),

  /** Delete a provider connection */
  deleteConnection: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a provider connection. Automations that use it will stop working. Find connection ids with {{tool:integration.listConnections}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: z.string().min(1).max(200).describe("Id of the connection."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /** Test a saved connection */
  testConnection: proc({
    ai: {
      effect: "read",
      description:
        "Test a saved connection against the live provider and report success or the error. Persists nothing. Find connection ids with {{tool:integration.listConnections}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(
      z.object({
        id: z.string().min(1).max(200).describe("Id of the connection."),
      }),
    )
    .output(TestConnectionResultSchema),

  /** Get dynamic options for cascading dropdowns (admin connection editor). */
  getConnectionOptions: proc({
    ai: {
      effect: "read",
      description:
        "Resolve the dynamic options (for example Jira projects or issue types) for a connection config field, as the connection editor does. Persists nothing.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(GetConnectionOptionsInputSchema)
    .output(z.array(ConnectionOptionSchema)),

  /**
   * Resolve a config field's dynamic options for any authenticated principal -
   * the non-admin counterpart of `getConnectionOptions`, mirroring
   * `listConnectionSummaries`. Automation authors are not necessarily
   * integration admins, so they (and the AI assistant authoring on their behalf)
   * need to resolve a field's valid values (Jira projects, issue types, ...)
   * without holding `integration.manage`. Returns option labels/values only -
   * the same data the editor dropdowns show, fetched from the live provider; no
   * connection config or secrets.
   */
  resolveConnectionOptions: proc({
    ai: {
      effect: "read",
      description:
        "Resolve the valid values for a dynamic config field (Jira projects, issue types and so on) from the live provider. Callable without integration admin rights; returns labels and values only.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [integrationAccess.read],
  })
    .input(GetConnectionOptionsInputSchema)
    .output(z.array(ConnectionOptionSchema)),

  // ==========================================================================
  // ONE-TIME MIGRATION SUPPORT (service-to-service)
  //
  // Exposed so `@checkstack/automation-backend` can read the legacy
  // `webhook_subscriptions` rows during boot and translate them into
  // automations. Plugins are sandboxed to their own schema, so this is
  // the only way to reach the legacy table from another plugin.
  // Once the legacy table is dropped in a follow-up release these
  // endpoints will be removed.
  // ==========================================================================

  listLegacySubscriptions: proc({
    operationType: "query",
    userType: "service",
    access: [],
  }).output(
    z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().optional(),
        providerId: z.string(),
        providerConfig: z.record(z.string(), z.unknown()),
        eventId: z.string(),
        systemFilter: z.array(z.string()).optional(),
        enabled: z.boolean(),
      }),
    ),
  ),
};

export type IntegrationContract = typeof integrationContract;

export const IntegrationApi = createClientDefinition(
  integrationContract,
  pluginMetadata,
);
