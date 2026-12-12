import { trimTrailingSlashes } from "@checkstack/common";

/**
 * Platform-wide facts about the REST API that are not per-endpoint:
 * authentication, versioning, input encoding, errors, pagination, limits. One
 * definition, rendered by the reference page's overview and returned verbatim
 * by `api-docs.getOverview` so an agent reads exactly what a person reads.
 */

export interface OverviewSection {
  id: string;
  title: string;
  /** Markdown. */
  body: string;
}

/** Static overview sections. `{base}` and `{keyPage}` are filled by the reader. */
export const API_OVERVIEW_SECTIONS: OverviewSection[] = [
  {
    id: "authentication",
    title: "Authentication",
    body: [
      "Send an application key in the `Authorization` header: `Authorization: Bearer ck_<application-id>_<secret>`.",
      "Create a key under **Settings > Teams and access > Applications** ({keyPage}). The secret is shown once; store it in an environment variable, never in source control.",
      "An application acts with the roles and team grants you give it, exactly like a user: every endpoint checks the same access rules. Endpoints marked `user` only accept a signed-in browser session and cannot be called with a key.",
      "Endpoints marked `public` can be called without a key for anything the anonymous role may read; sending a key adds the key's own grants.",
    ].join("\n\n"),
  },
  {
    id: "versioning",
    title: "Versioning",
    body: [
      "Every plugin has its own contract version. Call `{base}/rest/<plugin>/v<N>/<procedure>`; the unversioned `{base}/rest/<plugin>/<procedure>` is a permanent alias of v1.",
      "A released version is frozen: fields are only ever added. Deprecated endpoints are flagged here and keep working for at least one minor release before the next contract version removes them.",
    ].join("\n\n"),
  },
  {
    id: "requests",
    title: "Requests",
    body: [
      "Reads (`query`) are `GET` and take their input as query parameters in bracket notation: `?filter[status]=open&ids[0]=a&ids[1]=b`. Writes (`mutation`) are `POST` with a JSON body and `Content-Type: application/json`.",
      "Numbers, booleans and dates may be sent as strings in a query string; the API coerces them to the declared type. Query strings cannot carry `null` or empty arrays: use a `POST` endpoint or omit the field.",
      "Dates and timestamps are RFC 3339 strings with an explicit offset, e.g. `2026-07-01T22:00:00Z`.",
      "Ids are UUIDs returned by list endpoints, never names. Resolve a name with the plugin's list endpoint and its `query` filter.",
    ].join("\n\n"),
  },
  {
    id: "responses",
    title: "Responses and errors",
    body: [
      "Success is `200` with the JSON output described on each endpoint.",
      "An error is a JSON object `{ \"defined\": false, \"code\": \"FORBIDDEN\", \"status\": 403, \"message\": \"...\", \"data\": { ... } }` with the matching HTTP status. `data` is present for validation errors and lists every failing field with its path.",
      "Common codes: `BAD_REQUEST` (400, input failed validation), `UNAUTHORIZED` (401, missing or invalid key), `FORBIDDEN` (403, missing access rule or team grant), `NOT_FOUND` (404), `CONFLICT` (409), `INTERNAL_SERVER_ERROR` (500). Each endpoint lists the extra codes it can return and when.",
    ].join("\n\n"),
  },
  {
    id: "pagination",
    title: "Pagination and limits",
    body: [
      "Paginated lists take `limit` (1 to 100, default 20) and `offset` (default 0) and return `{ items, total, limit, offset }`. Page until `offset + items.length >= total`.",
      "Some reads take a smaller, endpoint-specific `limit` (for example `catalog.listSystems` caps at 500); the input schema shows each bound. Inputs are size-bounded: oversized strings and arrays are rejected with `BAD_REQUEST`.",
      "The REST layer applies no per-key request quota. A reverse proxy in front of your instance may; on `429` or `503` retry with exponential backoff.",
    ].join("\n\n"),
  },
  {
    id: "side-effects",
    title: "Side effects and idempotency",
    body: [
      "Reads never change anything. Each write documents what else a successful call does (notifications sent, events and automation triggers fired, queued jobs, team grants written or removed) and whether repeating it is safe.",
      "Creating calls are generally not idempotent: retrying after a timeout can create a duplicate, so list first. Set, update and delete-by-id calls can be repeated safely.",
    ].join("\n\n"),
  },
  {
    id: "sdk",
    title: "Typed SDK and MCP",
    body: [
      "`@checkstack/sdk` is a typed client generated from these same contracts: `createCheckstackClient({ baseUrl: \"{base}/rest\", headers })`. Every endpoint below shows its SDK call.",
      "AI agents can read this reference over MCP: `api-docs.searchEndpoints`, `api-docs.getEndpoint` and `api-docs.getOverview` return the same descriptions, schemas and examples.",
    ].join("\n\n"),
  },
];

/** The five error codes most integrations handle, with the HTTP status. */
export const STANDARD_ERROR_CODES: Array<{ code: string; status: number; meaning: string }> = [
  { code: "BAD_REQUEST", status: 400, meaning: "The input failed validation; `data` lists each field." },
  { code: "UNAUTHORIZED", status: 401, meaning: "No valid session or application key." },
  { code: "FORBIDDEN", status: 403, meaning: "The caller lacks the access rule or team grant." },
  { code: "NOT_FOUND", status: 404, meaning: "The referenced object does not exist." },
  { code: "CONFLICT", status: 409, meaning: "The change conflicts with current state (duplicate name, locked by GitOps)." },
];

/** Fill the `{base}` / `{keyPage}` placeholders of overview text. */
export function renderOverviewText({
  text,
  baseUrl,
  keyPageUrl,
}: {
  text: string;
  baseUrl: string;
  keyPageUrl: string;
}): string {
  return text
    .replaceAll("{base}", trimTrailingSlashes(baseUrl))
    .replaceAll("{keyPage}", keyPageUrl);
}
