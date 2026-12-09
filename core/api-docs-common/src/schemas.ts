import { z } from "zod";
import { EndpointGateSchema } from "./availability";

/** A JSON Schema document (free-form on the wire; read it with `parseJsonSchema`). */
const JsonSchemaDocument = z.record(z.string(), z.unknown());

const DeprecationSchema = z.object({
  since: z.string(),
  removeIn: z.string().optional(),
  use: z.string().optional(),
});

export const EndpointEffectSchema = z.enum(["read", "mutate", "destructive"]);

/** One endpoint in a list or search result (no schemas). */
export const EndpointSummarySchema = z.object({
  id: z
    .string()
    .describe("Stable id `<plugin>.<procedure>`, the plugin id and procedure name joined by a dot."),
  plugin: z.string().describe("Plugin id, the first segment of the REST path."),
  pluginTitle: z.string().describe("Display name of the plugin."),
  procedure: z.string().describe("Procedure name, the last segment of the REST path."),
  version: z.number().int().describe("Contract version served at `/rest/<plugin>/v<N>/...`."),
  method: z.enum(["GET", "POST"]).describe("GET for reads, POST for writes."),
  path: z.string().describe("REST path, e.g. `/rest/catalog/v1/listSystems`."),
  summary: z.string().describe("What the endpoint does, in one line."),
  effect: EndpointEffectSchema.describe("`read` changes nothing; `mutate` writes; `destructive` deletes or irreversibly changes data."),
  userType: z
    .enum(["anonymous", "public", "user", "service", "authenticated"])
    .describe("Who may call it. `authenticated` and `public` accept an application key; `user` needs a browser session; `service` is backend-only."),
  externallyAccessible: z
    .boolean()
    .describe("True when an application key can call it (`authenticated` or `public`)."),
  accessRules: z.array(z.string()).describe("Qualified access rule ids that grant the call globally."),
  deprecated: DeprecationSchema.optional().describe("Present when the endpoint is deprecated."),
  gate: EndpointGateSchema.describe("The authorization gate, for deciding whether a given caller can use it."),
});
export type EndpointSummary = z.infer<typeof EndpointSummarySchema>;

const AuthorizationDetailSchema = z.object({
  summary: z.string().describe("One paragraph stating who may call it."),
  globalRules: z.array(z.string()).describe("Access rules that satisfy the call on their own."),
  instance: z.array(z.string()).describe("Instance-level clauses (team grants, per-object checks), one sentence each."),
  handlerNote: z.string().optional().describe("Extra rule enforced inside the handler."),
});

const EndpointExampleSchema = z.object({
  title: z.string(),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
});

/** Everything about one endpoint. */
export const EndpointDetailSchema = EndpointSummarySchema.extend({
  description: z.string().describe("Markdown: when to use it and how it relates to other endpoints."),
  sideEffects: z.array(z.string()).describe("What a successful call changes beyond its own record."),
  notes: z.array(z.string()).describe("Pagination, limits, ordering, requirements."),
  errors: z.array(z.object({ code: z.string(), when: z.string() })).describe("Errors it can return and when."),
  idempotent: z.boolean().optional().describe("Whether repeating the identical call is safe. Absent on writes means not guaranteed."),
  authorization: AuthorizationDetailSchema,
  inputEncoding: z.enum(["query", "body"]).describe("`query`: bracket-notation query string; `body`: JSON body."),
  inputSchema: JsonSchemaDocument.nullable().describe("JSON Schema of the input; null when the endpoint takes none."),
  outputSchema: JsonSchemaDocument.nullable().describe("JSON Schema of the response body."),
  exampleInput: z.unknown().optional().describe("A valid example input."),
  exampleOutput: z.unknown().optional().describe("An example response."),
  examples: z.array(EndpointExampleSchema).describe("Authored worked examples."),
  requests: z.object({
    url: z.string(),
    curl: z.string(),
    fetch: z.string(),
    sdk: z.string(),
  }).describe("Copy-paste request snippets against this instance."),
  sdkCall: z.string().describe("Typed SDK call path, `client.<plugin>.<procedure>(input)`."),
});
export type EndpointDetail = z.infer<typeof EndpointDetailSchema>;

export const ApiPluginSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  version: z.number().int(),
  endpointCount: z.number().int(),
  externalEndpointCount: z.number().int().describe("Endpoints an application key can call."),
});
export type ApiPluginSummary = z.infer<typeof ApiPluginSummarySchema>;

export const ApiOverviewSchema = z.object({
  title: z.string(),
  baseUrl: z.string().describe("Origin the REST API is served from on this instance."),
  restBase: z.string().describe("`<baseUrl>/rest`, the base URL for the SDK."),
  openApiUrl: z.string().describe("URL of the OpenAPI document (needs the API documentation view access)."),
  authentication: z.object({
    scheme: z.string(),
    header: z.string(),
    createKeyAt: z.string().describe("Settings page where application keys are created."),
  }),
  sections: z.array(z.object({ id: z.string(), title: z.string(), body: z.string() })),
  errorCodes: z.array(z.object({ code: z.string(), status: z.number().int(), meaning: z.string() })),
  plugins: z.array(ApiPluginSummarySchema),
  totals: z.object({
    endpoints: z.number().int(),
    external: z.number().int(),
    deprecated: z.number().int(),
  }),
});
export type ApiOverview = z.infer<typeof ApiOverviewSchema>;

export const SearchEndpointsInputSchema = z
  .object({
    query: z
      .string()
      .max(200)
      .optional()
      .describe("Words from the endpoint name, summary or plugin, e.g. `create incident`. Omit to list."),
    plugin: z.string().max(100).optional().describe("Only this plugin id (see getOverview)."),
    effect: EndpointEffectSchema.optional().describe("Only reads, or only writes/deletes."),
    includeInternal: z
      .boolean()
      .optional()
      .describe("Also include `user` (browser-only), `service` and `anonymous` endpoints. Default false: only what an application key can call."),
    limit: z.number().int().min(1).max(1000).optional().describe("Max results (default 25)."),
    offset: z.number().int().min(0).optional(),
  })
  .optional();
export type SearchEndpointsInput = z.infer<typeof SearchEndpointsInputSchema>;

export const SearchEndpointsOutputSchema = z.object({
  total: z.number().int().describe("Matches before limit/offset."),
  endpoints: z.array(EndpointSummarySchema),
});

export const GetEndpointInputSchema = z.object({
  plugin: z.string().min(1).max(100).describe("Plugin id, e.g. `catalog`."),
  procedure: z.string().min(1).max(200).describe("Procedure name, e.g. `listSystems`."),
});
