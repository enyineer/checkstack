---
title: MCP server
description: "The stateless Checkstack MCP server over Streamable HTTP: tools, prompts, resources, the write-tools policy and how authorization is enforced."
---

Checkstack exposes a Model Context Protocol (MCP) server so external tooling can call the same tools the in-app agent uses, reads and changes alike. The server speaks Streamable HTTP (not the deprecated HTTP+SSE transport) and is mounted at `/api/ai/mcp`. Every tool call is authorized as the narrowed OAuth principal, server-side, so the model can never reach a tool its token does not allow.

## Transport and discovery

The endpoint is a stateless JSON-RPC 2.0 handler over HTTP POST. It implements:

- `initialize` requires a valid bearer token like every other method, negotiates the protocol version (a supported `protocolVersion` is echoed back, otherwise the server answers with `2025-06-18`), and returns `instructions` plus the `tools`, `prompts` and `resources` capabilities. No `Mcp-Session-Id` header is sent.
- `tools/list` returns the tools of the requested [toolset](#toolsets), with cursor pagination (`nextCursor`). Each descriptor carries `name`, the plugin-written `title` (required on every tool, never derived from the name), `description`, `inputSchema` and `annotations`. The input JSON schema is produced from the tool's zod schema (`toInputJsonSchema`, in zod's input mode so defaulted fields are not `required`), never hand-written. No `outputSchema` is advertised: the model never needs it, it was the largest part of the listing, and it would oblige every call to carry `structuredContent` (see below).
- `tools/call` runs any listed tool and returns ONE text content block: the result as compact JSON, wrapped as an untrusted-data block and bounded by the per-result size clamp (a trimmed result carries a `_truncated` hint telling the model to narrow or paginate). No `structuredContent` is sent. Clients such as Claude Code show `structuredContent` to the model instead of the text block, so sending the full output there bypassed both the clamp and the untrusted-data wrapper. Invalid arguments come back as `isError: true` with the zod issues, so the model can correct itself.
- `prompts/list` and `prompts/get` expose AI skills (see below). `resources/list` and `resources/read` expose the docs pages (see below). `ping` and `notifications/*` are answered too.
- A message without an id and a client's response get `202` without a body, and a body that is no JSON-RPC message gets error `-32600`. Batches are received from clients that speak `2025-03-26` (no `MCP-Protocol-Version` header), up to 50 messages; `2025-06-18` has no batching.

### Instructions

`initialize.instructions` is built per principal from the sections shared with chat and the headless agent (`core/ai-backend/src/prompt-sections.ts`: access scope, untrusted data, finding tools, investigating issues, ids), in their short `compactBody` form, a one-line RFC 3339 date rule, a note on how changes behave under the current write policy, how to call tools in the compact toolset (compact only), and an index of the domain guides (`aiGuidanceExtensionPoint`) whose tools the principal can call.

The guide bodies are not inlined. Clients truncate long instructions (Claude Code cut them off in the middle of the first guide), and every conversation would pay for every guide. The index lists each guide's id and title, and the model reads a guide on demand with `ai_getGuidance`:

```text
## Task guides
Before one of these tasks, read its guide with ai_getGuidance (the id is the topic): it names the tools and the mistakes to avoid.
- automation.building: Building automations
- dashboards.building-dashboards: Building dashboards
```

The instructions stay a short index on purpose: some clients cut them off at 4096 characters, so `MCP_INSTRUCTIONS_BUDGET` (3000) keeps headroom, and `instructions.test.ts` asserts it for ten guides on the compact toolset. When you add wording to a generic section, give it a short `compactBody` and keep the full text in `body`. The full text of the shortened sections (finding tools, investigating, ids, plus the date rule) is served as the `platform.working-rules` guide, which the server adds for principals who hold `ai_findTools` or `system_issues`.

`ai_getGuidance` is an MCP-only tool answered by the server itself (`core/ai-backend/src/mcp/meta-tools.ts`). It is listed only when the principal has at least one guide, returns the guide as markdown, and answers an unknown topic with the list of available ids.

## Building integrations

To write code against the REST API, an agent reads `api-docs.getOverview` (authentication, errors, versioning), finds endpoints with `api-docs.searchEndpoints` and reads one with `api-docs.getEndpoint` (schemas, access, curl, fetch and SDK examples). The `api-docs.building-integrations` guidance describes the chain. See [API reference](/checkstack/developer-guide/tooling/api-reference/).

## Toolsets

A client picks a toolset with the `toolset` query parameter on the endpoint URL. The token, the authorization and the audit are the same for both.

| URL | `tools/list` returns |
| --- | --- |
| `/api/ai/mcp` (`full`, the default) | Every tool the principal may call |
| `/api/ai/mcp?toolset=compact` | The core tools (`ai_findTools`, `system_issues`, the main list tools, ...), plus `ai_callTool` and `ai_callWriteTool` |

Use `full` with clients that load tool definitions on demand (Claude Code's tool search): the model then calls every tool natively. Use `compact` with clients that put every listed tool into the model's context up front (Claude on the web and desktop, most IDE clients): the full catalog is several hundred tools and costs tens of thousands of tokens before the first message, while the compact list is a few thousand.

In the compact toolset the model works the way the in-app chat does: it finds a tool with `ai_findTools`, whose results then also carry each tool's `inputSchema`, and calls it through a gateway:

```json
{
  "name": "ai_callTool",
  "arguments": { "name": "incident_list", "arguments": { "status": "open" } }
}
```

- `ai_callTool` calls only read tools and is annotated `readOnlyHint: true`, so a client may auto-approve it. `ai_callWriteTool` calls only mutate and destructive tools, is annotated `destructiveHint: true`, and is listed only when the principal has a write tool the write policy allows. Calling a tool through the wrong gateway is refused with a hint to use the other one.
- A gateway call re-enters the normal `tools/call` path for the target, so the resolver gate, the write policy, the tool budget, validation, propose/apply and the audit row (recorded under the target's name) apply exactly as for a direct call.
- A direct `tools/call` of any tool keeps working in the compact toolset; the toolset only changes what is listed.

The query parameter does not change the OAuth resource: the protected-resource metadata still names `/api/ai/mcp`, and MCP SDK clients accept it because the endpoint path is unchanged.

### Tool annotations

Every tool carries `annotations` so clients can ask for the right approval:

```json
{
  "title": "Resolve incident",
  "readOnlyHint": false,
  "destructiveHint": false,
  "openWorldHint": false
}
```

Reads set `readOnlyHint: true` and `idempotentHint: true`. Mutating tools set `destructiveHint: false` and destructive tools set it to `true`. `openWorldHint` is always `false`: the tools only touch Checkstack.

### Unauthenticated requests get an OAuth challenge

Any request without a valid token (`initialize` included) is answered with HTTP `401` and a `WWW-Authenticate` challenge that points at the protected-resource metadata, as the MCP authorization spec and RFC 9728 require:

```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://your-checkstack/.well-known/oauth-protected-resource/api/ai/mcp"
```

This header is how an MCP client (Claude Code, Claude Desktop, any MCP SDK client) finds the authorization server and starts the OAuth flow. The URL is derived from `BASE_URL`.

### No sessions

The server keeps no per-connection state: it neither issues nor requires `Mcp-Session-Id` (sessions are optional in the spec). Every request is authenticated by its own bearer token, so any pod can answer any request. A cross-site request (a browser `Origin` whose host differs from the endpoint's) is refused with `403` before any work; normal server-to-server clients omit `Origin` and are unaffected.

OAuth discovery documents are served at the origin root and registration under the better-auth mount (see [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/)):

- `/.well-known/oauth-protected-resource/api/ai/mcp` (RFC 9728 protected-resource metadata)
- `/.well-known/oauth-authorization-server/api/auth` (RFC 8414 authorization-server metadata)
- `/api/auth/.well-known/openid-configuration` (OIDC discovery)
- `/api/auth/oauth2/register` (Dynamic Client Registration)

## Auth flow

A client obtains an opaque OAuth access token (via the authorization code flow, after consent), then calls the MCP endpoint with `Authorization: Bearer <token>`. On every request:

1. The token is introspected and narrowed to a live principal (the narrow-only model).
2. `tools/list` is filtered by the resolver and the write level, so the client only ever sees tools the principal may call.
3. `tools/call` re-enters the live router as that principal, forwarding the same bearer token, so the handler re-checks authorization. The resolver gate also refuses an out-of-scope tool before re-entry.

> [!IMPORTANT]
> Authorization is enforced in the handler, never by the model. The model is treated as an untrusted caller that happens to be good at picking arguments. A `tools/call` for a tool outside the token's scopes is refused server-side, not merely hidden from `tools/list`.

## Tools and the write level

Every tool the principal may call over the `mcp` transport is callable, and listed in the full toolset: reads, mutating tools and destructive tools. Tools restricted to other transports (for example `ai.askOperator`, which is chat-only) are never listed and are refused by name. `ai.findTools` is listed too, so a client can search a large catalog.

A mutate or destructive call is applied directly: the MCP client's own tool approval is the consent. It runs through the same propose and apply service chat auto mode uses, with transport `mcp`, so the `ai_tool_calls` audit rows and the live authorization re-check are identical to every other AI change. The call still re-enters the router as the principal, so team scoping applies, and an OAuth token with only `checkstack:read` never sees tools that need a `*.manage` rule.

The write level of a connection is `min(choice, ceiling)`:

- **The ceiling** is the `writeTools` setting of `ai.mcp-oauth` (default `all`), shared from `@checkstack/auth-common`. It is the most any connection may get.
- **The choice** is what the user picked for THIS connection on the OAuth consent screen, limited to the levels at or below the ceiling, defaulting to `none` (read-only). It is stored with the grant as one of the write-level scopes (see [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/)) and read from the scopes of the token on every call (`writeToolsLevelFromScopes`), so it survives a token refresh.

| Effective level | Listed and callable |
| --- | --- |
| `none` | Read tools only |
| `non-destructive` | Read and mutate tools; destructive tools are not listed and a call is refused with `403` |
| `all` | Everything the principal may call |

ai-backend reads the ceiling on every request through the service procedure `getMcpWriteToolsPolicy` (auth-backend), so a change applies on every pod at once. If the ceiling cannot be read, the server fails closed to `none`. A token without a level scope is read-only. The same level applies when the token is used on the RPC and REST routes (see [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/)).

```ts
import { resolveEffectiveWriteTools } from "@checkstack/auth-common";

resolveEffectiveWriteTools({ choice: "all", ceiling: "none" }); // "none"
```

## Prompts and resources

`prompts/list` exposes the chat-target AI skills the principal can use (`ai.skill.read`). A prompt's arguments come from the skill itself: every `{{name}}` placeholder in its instructions or starter prompt is a required argument, and a skill without placeholders takes one optional `task`. `prompts/get` returns the rendered skill as a user message.

`resources/list` exposes the docs pages from the generated docs index as `checkstack-docs://<slug>` (`text/markdown`; the home page is `checkstack-docs://index`), and `resources/read` returns a page. Chat keeps its own docs tools.

## Connecting a client

An admin first enables the server in **Settings > Organization > AI tools** (`/settings/ai-tools`). Point any MCP client that supports OAuth and Streamable HTTP at the endpoint, for example Claude Code:

```bash
claude mcp add --transport http checkstack https://your-checkstack/api/ai/mcp
```

The manual protocol walk-through, for debugging:

```bash
# 1. Discover the authorization server.
curl https://your-checkstack/.well-known/oauth-protected-resource/api/ai/mcp

# 2. After the OAuth flow yields a token, initialize. No session id is returned
#    or needed: each request stands alone.
curl -X POST https://your-checkstack/api/ai/mcp \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize"}'

# 3. List tools (add "params":{"cursor":"..."} for the next page; append
#    ?toolset=compact to the URL for the compact toolset).
curl -X POST https://your-checkstack/api/ai/mcp \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 4. Call a tool.
curl -X POST https://your-checkstack/api/ai/mcp \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"incident_list","arguments":{}}}'
```

## Token lifetimes and revocation

Lifetimes come from the `ai.mcp-oauth` config (`accessTokenTtlSeconds`, default 3600, bounds 300 to 86400; `refreshTokenTtlSeconds`, default 2592000, bounds 3600 to 31536000) and are passed to Better Auth's provider by `buildMcpProviderOptions` as `accessTokenExpiresIn` / `refreshTokenExpiresIn`. Refresh tokens rotate, so the refresh lifetime is sliding.

Better Auth's `/oauth2/delete-consent` only deletes the consent row: issued access and refresh tokens keep working, and the refresh grant does not re-check consent. Revocation therefore goes through the auth plugin's session procedures, which delete the consent AND the client's tokens in one transaction:

```ts
// core/auth-common: self-service, always scoped to the caller
// and interactive-only: no access token or connected app may call them
listMySessions: proc({ userType: "user", access: [], interactiveOnly: true, ai: { exclude: "..." } })
revokeMySession: proc({ ... }).input(z.object({
  kind: z.enum(["browser", "oauth-client"]),
  id: z.string(), // session id or OAuth client_id
}))
revokeAllMyOtherSessions: proc({ ... }).input(z.object({
  includeOAuthClients: z.boolean().default(true),
}))
// admin: listUserSessions / revokeUserSession / revokeAllUserSessions
// (auth.users.manage), listOAuthClients / deleteOAuthClient (auth.strategies.manage)
```

Revoking a browser session also deletes the OAuth tokens bound to it, mirroring Better Auth's own sign-out cleanup (which only runs when Better Auth deletes the session itself): every access token issued in the session and every refresh token without `offline_access`. An `offline_access` grant outlives the session by design and stays listed as a connected app; "sign out everywhere" revokes it too.

## State and scale

The server holds no state of its own. A principal's rights are re-derived from the durable OAuth token on every request, the write policy is read from shared config, and the rate-limit counters, token state and audit rows live in shared Postgres. So any pod answers the same way for the same token. A revoked token is a deleted row, so the next introspection on any pod fails.

Browser sessions are the one cached path: Better Auth serves a session from a signed cookie cache for up to 5 minutes without reading the database. Revoking a browser session therefore also writes a `revoked-session:<id>` marker to the shared auth cache (TTL: cookie-cache lifetime plus a minute), and request authentication rejects a session that carries one. Cross-pod correctness of that marker relies on a distributed cache backend (Redis), like every other auth cache entry; on the in-memory backend a cookie-cached session can survive revocation on another pod for at most 5 minutes. The behavior is pinned by `core/auth-backend/src/account-sessions.it.test.ts`, which simulates two pods against one Postgres and runs Better Auth's real refresh grant.

## Related

The MCP server resolves its tools through the [tool registry](/checkstack/developer-guide/ai/tool-registry/), authenticates via [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/), applies mutating tools through the [propose and apply](/checkstack/developer-guide/ai/propose-apply/) service, and shares its spine with the [internal chat](/checkstack/developer-guide/ai/chat/). The wire behavior (initialize / tools-list / tools-call, an out-of-scope tool refused with 403 without re-entering the router, and write tools audited with transport `mcp`, and the `writeTools` caps) is exercised by `core/ai-backend/src/mcp/server.test.ts` and the env-gated `core/ai-backend/src/mcp/mcp-conformance.it.test.ts`. See the [AI platform overview](/checkstack/developer-guide/ai/) for the full security model.
