// Schemas - Zod validators for API contracts
export {
  // Provider info
  IntegrationProviderInfoSchema,
  type IntegrationProviderInfo,
  TestConnectionResultSchema,
  type TestConnectionResult,
  // Connection management
  ProviderConnectionSchema,
  type ProviderConnection,
  ProviderConnectionRedactedSchema,
  type ProviderConnectionRedacted,
  ConnectionSummarySchema,
  type ConnectionSummary,
  integrationProviderRegistry,
  CreateConnectionInputSchema,
  type CreateConnectionInput,
  UpdateConnectionInputSchema,
  type UpdateConnectionInput,
  GetConnectionOptionsInputSchema,
  type GetConnectionOptionsInput,
  ConnectionOptionSchema,
  type ConnectionOptionOutput,
} from "./schemas";

// NOTE: All backend-only types (IntegrationProvider, IntegrationDeliveryContext, etc.)
// are defined in @checkstack/integration-backend/provider-types.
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
