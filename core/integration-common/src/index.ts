// Schemas - Zod validators for API contracts
export {
  // Provider info
  IntegrationProviderInfoSchema,
  type IntegrationProviderInfo,
  // Connection management
  ProviderConnectionSchema,
  type ProviderConnection,
  ProviderConnectionRedactedSchema,
  type ProviderConnectionRedacted,
  ConnectionSummarySchema,
  ConnectionUsageSchema,
  type ConnectionUsage,
  integrationProviderRegistry,
  CreateConnectionInputSchema,
  UpdateConnectionInputSchema,
  GetConnectionOptionsInputSchema,
  type GetConnectionOptionsInput,
  ConnectionOptionSchema,
  type ConnectionOptionOutput,
} from "./schemas";

// NOTE: The backend-only contract (IntegrationProvider, connectionStoreRef, ...)
// is defined in @checkstack/integration-backend-api.
// Frontend code should only use the Zod schemas above for API contracts.

// Access rules
export * from "./access";
export * from "./capabilities";

// RPC Contract
export * from "./rpc-contract";

// Plugin Metadata
export * from "./plugin-metadata";

// Routes
export { integrationRoutes } from "./routes";
export { integrationSettingsPage } from "./settings";
