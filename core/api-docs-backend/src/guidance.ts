import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to build an integration against the REST API with the docs tools.
 * Discovery first: never write a request from memory, because an input field
 * that does not exist (or a missing required one) is rejected with
 * BAD_REQUEST, and the access an endpoint needs decides whether the key can
 * call it at all.
 */
export const API_INTEGRATION_INSTRUCTION =
  "When the operator asks you to build an integration, script or client against the Checkstack REST API, " +
  "read the real API instead of recalling it. Call {{tool:api-docs.getOverview}} once for the base URL, " +
  "authentication (an application key sent as a Bearer token), versioning, how GET inputs are encoded " +
  "(bracket-notation query string) versus POST (JSON body), the error format and pagination. Then find endpoints with " +
  "{{tool:api-docs.searchEndpoints}} using the words of the task (for example `create incident`); it returns only " +
  "endpoints an application key can call unless you pass includeInternal. For each endpoint you will use, call " +
  "{{tool:api-docs.getEndpoint}} and copy from it: the input and output JSON Schema, the example input, " +
  "the side effects (a write may notify subscribers or fire automations, so say so before suggesting it), " +
  "idempotency (creates are not safe to retry blindly), the errors it can return, and the curl, fetch or typed SDK " +
  "snippet. Ids are UUIDs: resolve names with the plugin's list endpoint, never guess them. " +
  "Tell the operator which access rules or team grants the application needs (the authorization field), and that the " +
  "key is created under Settings > Teams and access > Applications; never ask them to paste the secret into the chat. " +
  "Read the key from an environment variable in code you write. Prefer the typed SDK (@checkstack/sdk) for TypeScript, " +
  "plain HTTP for other languages. Handle the error codes the endpoint documents, page lists until " +
  "offset + items.length reaches total, and do not call deprecated endpoints (use the replacement the docs name).";

export function buildApiDocsGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "building-integrations",
      title: "Building integrations against the REST API",
      body: API_INTEGRATION_INSTRUCTION,
      tools: [
        "api-docs.getOverview",
        "api-docs.searchEndpoints",
        "api-docs.getEndpoint",
      ],
    },
  ];
}
