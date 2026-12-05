---
"@checkstack/ai-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

The MCP server now exposes every tool the caller may use, not only reads. `tools/list` returns read, mutate and destructive tools over the `mcp` transport (plus `ai.findTools`) with cursor pagination, a humanized `title`, `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and JSON schemas generated from each tool's zod schemas. Mutating and destructive calls apply directly (the MCP client's own approval is the consent) through the same propose and apply service chat auto mode uses, so they are audited with transport `mcp` and re-check authorization live. Invalid arguments return `isError` with the zod issues, and result text is wrapped as untrusted data. `initialize` returns `instructions` built from the shared prompt sections and the domain guidance sections, and advertises the `prompts` (AI skills) and `resources` (docs pages as `checkstack-docs://<slug>`) capabilities.

A new `writeTools` setting (`none`, `non-destructive` or `all`, default `all`) in the `ai.mcp-oauth` settings caps what MCP clients may change; it is shown in Settings -> Authentication -> MCP Server and read by ai-backend through the new service procedure `getMcpWriteToolsPolicy`.

BREAKING CHANGES: the MCP server is stateless. It no longer sends or requires `Mcp-Session-Id`, so clients that relied on the header being present must stop expecting it (spec-compliant clients are unaffected). Write tools are now exposed over MCP by default, so existing deployments should set **Write tools** to `none` if clients must stay read-only. `createMcpRequestHandler` takes `mutator`, `getWriteToolsPolicy` and optional `listSkills`, `docs` and `getGuidanceSections`, and no longer takes `connections`; the MCP connection registry was removed. `mcpOAuthSettingsSchema` and the `setMcpOAuthSettings` input gained a required `writeTools` field.
