import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import {
  ResourceIdSchema,
  defineConfigRegistry,
  registryConfig,
  pluginIconSchema,
} from "@checkstack/common";

// =============================================================================
// Integration Provider Schemas
// =============================================================================

/** Documentation schema for provider setup help */
export const ProviderDocumentationSchema = z
  .object({
    /** Brief setup instructions (rendered as markdown) */
    setupGuide: z.string().optional(),
    /** Example request body (JSON string for syntax highlighting) */
    examplePayload: z.string().optional(),
    /** HTTP headers that will be sent with each request */
    headers: z
      .array(
        z.object({
          name: z.string(),
          description: z.string(),
        })
      )
      .optional(),
    /** Link to external documentation */
    externalDocsUrl: z.string().url().optional(),
  })
  .optional();

/** Provider info for API responses */
export const IntegrationProviderInfoSchema = z.object({
  /** Qualified ID: {pluginId}.{providerId} */
  qualifiedId: z.string(),
  /** Display name */
  displayName: z.string(),
  /** Description */
  description: z.string().optional(),
  /** Lucide icon name */
  icon: pluginIconSchema.optional(),
  /** Owner plugin ID */
  ownerPluginId: z.string(),
  /** JSON Schema for connection config (for DynamicForm in connection management) */
  connectionSchema: z.record(z.string(), z.unknown()).optional(),
  /** What uses its connections, as a plural phrase: "Automations", "On-call schedules" */
  usedBy: z.string(),
  /** Optional documentation to help users configure their endpoints */
  documentation: ProviderDocumentationSchema,
});
export type IntegrationProviderInfo = z.infer<
  typeof IntegrationProviderInfoSchema
>;

// =============================================================================
// Provider Connection Schemas
// =============================================================================

/** Provider connection record (site-wide credentials) */
export const ProviderConnectionSchema = z.object({
  /** Unique connection ID */
  id: z.string(),
  /** Qualified provider ID this connection belongs to */
  providerId: z.string(),
  /** Display name for this connection */
  name: z.string().min(1).max(100),
  /** Connection configuration (provider-specific, secrets redacted for API) */
  config: z.record(z.string(), z.unknown()),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type ProviderConnection = z.infer<typeof ProviderConnectionSchema>;

/** Redacted connection for API responses (no secrets) */
export const ProviderConnectionRedactedSchema = z.object({
  id: z.string(),
  providerId: z.string(),
  name: z.string(),
  /** Redacted config (secret fields removed) */
  configPreview: z.record(z.string(), z.unknown()),
  /**
   * The secret fields that hold a stored value. An edit form shows "stored"
   * only for these; an optional secret that was never saved reads as empty.
   */
  storedSecretFields: z.array(z.string()),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type ProviderConnectionRedacted = z.infer<
  typeof ProviderConnectionRedactedSchema
>;

/**
 * Name-only summary of a configured connection - just enough for an automation
 * author (or the AI assistant) to pick a `connectionId` for an integration
 * action. Carries NO config/secrets (not even the redacted preview), so it is
 * safe to expose to any authenticated principal, unlike the admin-only
 * {@link ProviderConnectionRedactedSchema}.
 */
export const ConnectionSummarySchema = z.object({
  id: z.string(),
  providerId: z.string(),
  name: z.string(),
});

/** What uses a connection: asked before it is deleted. */
export const ConnectionUsageSchema = z.object({
  /** Only what the caller may read. */
  uses: z.array(
    z.object({
      /** What it is: "Automation", "On-call schedule". */
      kindLabel: z.string(),
      name: z.string(),
      /** Where it is changed. */
      href: z.string().optional(),
    }),
  ),
  /** How many more things use it that the caller may not see. */
  hiddenCount: z.number().int(),
  /** False when a plugin could not answer: more may use it than listed. */
  complete: z.boolean(),
});
export type ConnectionUsage = z.infer<typeof ConnectionUsageSchema>;

/**
 * The integration providers, whose connection config a contract carries
 * opaquely. integration-backend validates it for the AI dry run.
 */
export const integrationProviderRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "providers",
  label: "Integration provider",
});

/** Input for creating a provider connection */
export const CreateConnectionInputSchema = z.object({
  providerId: z
    .string()
    .min(1)
    .max(200)
    .describe(
      "Qualified provider id from the integration provider list, e.g. `jira.jira`.",
    ),
  name: z.string().min(1).max(100).describe("Display name of the connection."),
  config: registryConfig({
    registry: integrationProviderRegistry,
    typeField: "providerId",
  }).describe(
    "Provider-specific connection config, validated against the provider's connection schema.",
  ),
});

/** Input for updating a provider connection */
export const UpdateConnectionInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the connection to update."),
  updates: z.object({
    name: z.string().min(1).max(100).optional().describe("New display name."),
    config: registryConfig({
      registry: integrationProviderRegistry,
      objectIdField: "id",
      mode: "patch",
      secretsKept: true,
    })
      .optional()
      .describe(
        "Partial config update: only the fields you send change, omitted secret fields keep their stored value.",
      ),
  }),
});

/** Input for getting connection options (cascading dropdowns) */
export const GetConnectionOptionsInputSchema = z.object({
  providerId: z
    .string()
    .min(1)
    .max(200)
    .describe("Qualified provider id the connection belongs to."),
  connectionId: z
    .string()
    .min(1)
    .max(200)
    .describe("Id of the connection used to reach the provider."),
  resolverName: z
    .string()
    .min(1)
    .max(200)
    .describe("Name of the options resolver declared on the config field."),
  context: z
    .record(z.string(), z.unknown())
    .default({})
    .describe("Values of the other form fields the resolver depends on."),
});
export type GetConnectionOptionsInput = z.infer<
  typeof GetConnectionOptionsInputSchema
>;

/** Option returned from getConnectionOptions */
export const ConnectionOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});
export type ConnectionOptionOutput = z.infer<typeof ConnectionOptionSchema>;

// =============================================================================
// Test Connection Schema
// =============================================================================

// The result of testing a provider connection is the platform-wide
// `connectionTestResultSchema` from `@checkstack/common`.
