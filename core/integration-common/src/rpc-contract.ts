import { z } from "zod";
import { integrationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  connectionTestResultSchema,
  createClientDefinition,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import {
  IntegrationProviderInfoSchema,
  ProviderConnectionRedactedSchema,
  ConnectionSummarySchema,
  ConnectionUsageSchema,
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
  // PROVIDER DISCOVERY (read)
  // ==========================================================================

  /** List all registered integration providers (connection-capable plugins) */
  listProviders: proc({
    ai: {
      label: "List integration providers",
      effect: "read",
      description:
        "List the registered integration providers (Jira, webhook, Teams and so on) that can have connections. Use the provider id with {{tool:integration.listConnections}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.read],
  }).output(z.array(IntegrationProviderInfoSchema)),

  /** Test a provider connection with given config */
  testProviderConnection: proc({
    docs: {
      summary: "Test connection settings before saving them",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ai: {
      label: "Test integration provider connection",
      effect: "mutate",
      description:
        "Try a provider connection config against the live provider without saving anything, and report whether it works. Find provider ids with {{tool:integration.listProviders}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(
      z.object({
        providerId: ResourceIdSchema
          .describe("Qualified provider id from the provider list."),
        config: z
          .record(z.string(), z.unknown())
          .describe("Connection config to try, without saving it."),
      })
    )
    .output(connectionTestResultSchema),

  // ==========================================================================
  // CONNECTION MANAGEMENT (read the redacted list, manage to change)
  // ==========================================================================

  /** List all connections for a provider */
  listConnections: proc({
    ai: {
      label: "List integration connections",
      effect: "read",
      description:
        "List the saved connections of one provider with a redacted config preview (secret fields removed). Find provider ids with {{tool:integration.listProviders}}.",
    },
    userType: "authenticated",
    // Read level: the preview is redacted (secret fields removed), so a viewer
    // sees the integrations page read-only.
    access: [integrationAccess.read],
  })
    .input(
      z.object({
        providerId: ResourceIdSchema
          .describe("Qualified provider id from the provider list."),
      }),
    )
    .output(z.array(ProviderConnectionRedactedSchema)),

  /**
   * List name-only connection summaries for a provider. Unlike
   * `listConnections` (returns the redacted config preview), this returns just
   * `{ id, providerId, name }` - so an automation author can discover which
   * `connectionId` to wire into an integration action. Carries no config or
   * secrets.
   */
  listConnectionSummaries: proc({
    ai: {
      label: "List integration connection summaries",
      effect: "read",
      description:
        "List just the id and name of each connection of a provider, with no config. Use this to find the connectionId to wire into an integration action.",
    },
    userType: "authenticated",
    access: [integrationAccess.read],
  })
    .input(
      z.object({
        providerId: ResourceIdSchema
          .describe("Qualified provider id from the provider list."),
      }),
    )
    .output(z.array(ConnectionSummarySchema)),

  /** Get a single connection (redacted) */
  getConnection: proc({
    ai: {
      label: "Get integration connection",
      effect: "read",
      description:
        "Get one saved connection with a redacted config preview (secret fields removed). Find connection ids with {{tool:integration.listConnections}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.read],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the connection."),
      }),
    )
    .output(ProviderConnectionRedactedSchema),

  /** What uses a connection (asked before it is deleted) */
  getConnectionUsage: proc({
    ai: {
      label: "Get integration connection usage",
      effect: "read",
      description:
        "List what uses a connection: automations, on-call schedules and so on. Check this before deleting one. Things you may not see are only counted in hiddenCount; when complete is false, more may use it than listed. Find connection ids with {{tool:integration.listConnections}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.read],
    accessNote: {
      summary:
        "each contributing plugin names only what the caller may read and counts " +
        "the rest (hiddenCount), never naming it.",
    },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the connection."),
      }),
    )
    .output(ConnectionUsageSchema),

  /** Create a new provider connection */
  createConnection: proc({
    docs: {
      summary: "Create a site-wide connection to an external provider",
      sideEffects: [
        "Validates the config against the provider's connection schema and stores the connection, with credentials kept out of every read.",
      ],
      notes: [
        "The response carries a redacted preview; credentials are never returned.",
        "Invalid config is rejected with each field issue and its path.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No provider has this id." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Create integration connection",
      effect: "mutate",
      description:
        "Create a provider connection from a config validated against the provider's schema. Find provider ids with {{tool:integration.listProviders}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .input(CreateConnectionInputSchema)
    .output(ProviderConnectionRedactedSchema),

  /** Update a provider connection */
  updateConnection: proc({
    docs: {
      summary: "Change a connection's name or config",
      sideEffects: [
        "Stores the update to the connection.",
      ],
      notes: [
        "The final merged config (existing values overlaid by your patch) is validated like a create.",
        "A stored secret is not sent to a new address: changing the address needs the secret again.",
        "The response carries a redacted preview.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No connection has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update integration connection",
      effect: "mutate",
      names: {
        id: { noun: "connection", read: { procedure: "getConnection", args: { id: "$id" } } },
      },
      description:
        "Update a connection's name or config. Secret fields that are omitted keep their stored value, except when an address they are sent to changes: then give them again. Find connection ids with {{tool:integration.listConnections}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateConnectionInputSchema)
    .output(ProviderConnectionRedactedSchema),

  /** Delete a provider connection */
  deleteConnection: proc({
    docs: {
      summary: "Delete a connection",
      sideEffects: [
        "Deletes the connection and its stored credentials.",
      ],
      notes: [
        "Whatever uses the connection is not changed and stops working; ask `getConnectionUsage` first.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No connection has this id." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Delete integration connection",
      effect: "destructive",
      names: {
        id: { noun: "connection", read: { procedure: "getConnection", args: { id: "$id" } } },
      },
      description:
        "Delete a provider connection. Whatever uses it stops working: check {{tool:integration.getConnectionUsage}} first. Find connection ids with {{tool:integration.listConnections}}.",
    },
    userType: "authenticated",
    access: [integrationAccess.manage],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the connection."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /** Test a saved connection */
  testConnection: proc({
    docs: {
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
      summary: "Test a saved connection with its stored credentials",
      notes: [
        "Returns `success: false` with a message instead of throwing when the connection or provider is missing or the provider test fails.",
      ],
    },
    ai: {
      label: "Test integration connection",
      effect: "mutate",
      names: {
        id: { noun: "connection", read: { procedure: "getConnection", args: { id: "$id" } } },
      },
      description:
        "Test a saved connection against the live provider and report success or the error. Persists nothing. Find connection ids with {{tool:integration.listConnections}}.",
    },
    userType: "authenticated",
    // Operate level: testing a saved connection changes nothing.
    access: [integrationAccess.operate],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the connection."),
      }),
    )
    .output(connectionTestResultSchema),

  /** Get dynamic options for cascading dropdowns (admin connection editor). */
  getConnectionOptions: proc({
    ai: {
      label: "Get integration connection options",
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
      label: "Resolve integration connection options",
      effect: "read",
      description:
        "Resolve the valid values for a dynamic config field (Jira projects, issue types and so on) from the live provider. Callable without integration admin rights; returns labels and values only.",
    },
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
    docs: {
      summary: "List the legacy webhook subscriptions awaiting migration (service only)",
      description: "One-time migration support: the automation backend reads the old `webhook_subscriptions` rows at boot and translates them into automations. Removed once the legacy table is dropped.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  }).output(
    z.array(
      z.object({
        id: ResourceIdSchema,
        name: z.string(),
        description: z.string().optional(),
        providerId: ResourceIdSchema,
        providerConfig: z.record(z.string(), z.unknown()),
        eventId: ResourceIdSchema,
        systemFilter: z.array(z.string()).optional(),
        enabled: z.boolean(),
      }),
    ),
  ),
};

export const IntegrationApi = createClientDefinition({ plugin: pluginMetadata, contract: integrationContract });
