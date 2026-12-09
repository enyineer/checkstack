import { createClientDefinition, proc } from "@checkstack/common";
import { apiDocsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  ApiOverviewSchema,
  EndpointDetailSchema,
  GetEndpointInputSchema,
  SearchEndpointsInputSchema,
  SearchEndpointsOutputSchema,
} from "./schemas";
import { z } from "zod";

/**
 * Read-only contract over the platform's own API reference. The reference page
 * and AI agents (chat assistant, MCP clients) both read it, so a person and an
 * agent building an integration see the same descriptions, schemas and
 * examples.
 */
export const apiDocsContract = {
  getOverview: proc({
    operationType: "query",
    userType: "authenticated",
    access: [apiDocsAccess.view],
    ai: {
      effect: "read",
      description:
        "Read how to call the Checkstack REST API: base URL, authentication with an application key, versioning, input encoding for reads and writes, the error format, pagination, and the list of plugins with their endpoint counts. Start here when building an integration, then use {{tool:api-docs.searchEndpoints}} to find endpoints and {{tool:api-docs.getEndpoint}} for one endpoint's schemas and examples.",
    },
    docs: {
      summary: "Describe how to call the REST API and list its plugins",
      notes: ["The same text the Developer tools overview shows."],
    },
  })
    .input(z.void())
    .output(ApiOverviewSchema),

  searchEndpoints: proc({
    operationType: "query",
    userType: "authenticated",
    access: [apiDocsAccess.view],
    ai: {
      effect: "read",
      description:
        "Find REST endpoints by words from their name or description, for example `create incident` or `silence anomaly`. Returns ranked summaries with the path, whether it reads or writes, and who may call it; by default only endpoints an application key can call. Filter by plugin or by effect (read vs write). Pass the plugin and procedure of a hit to {{tool:api-docs.getEndpoint}} for its schemas, side effects and request examples.",
    },
    docs: {
      summary: "Search the REST endpoints by name or description",
      notes: [
        "Every query word must match the endpoint name, plugin or summary; name matches rank first.",
        "Without a query the endpoints are listed in plugin and procedure order.",
        "`limit` defaults to 25 and is at most 1000; page with `offset`.",
      ],
    },
  })
    .input(SearchEndpointsInputSchema)
    .output(SearchEndpointsOutputSchema),

  getEndpoint: proc({
    operationType: "query",
    userType: "authenticated",
    access: [apiDocsAccess.view],
    ai: {
      effect: "read",
      description:
        "Read everything about one REST endpoint: what it does, when to use it, side effects (notifications, events, jobs), idempotency, errors, who may call it (access rules and team scoping), the input and output as JSON Schema, an example payload, and copy-paste curl, fetch and typed-SDK requests against this instance. Find the plugin and procedure with {{tool:api-docs.searchEndpoints}}.",
    },
    docs: {
      summary: "Read the full documentation of one REST endpoint",
      errors: [
        { code: "NOT_FOUND", when: "No such plugin or procedure is registered on this instance." },
      ],
    },
  })
    .input(GetEndpointInputSchema)
    .output(EndpointDetailSchema),
};

export type ApiDocsContract = typeof apiDocsContract;

export const ApiDocsApi = createClientDefinition(apiDocsContract, pluginMetadata);
