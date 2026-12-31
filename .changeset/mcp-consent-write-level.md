---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ai-backend": minor
---

MCP write tools are chosen per connection. The admin `writeTools` setting of `ai.mcp-oauth` is now a CEILING (the most any connection may change); on the OAuth consent screen the user picks the level for that one connection, from the levels at or below the ceiling, defaulting to `none` (read-only). The choice is stored with the grant as a write-level scope (`checkstack:write:none`, `checkstack:write:safe`, or `checkstack:write`) and enforced by the MCP server as `min(choice, ceiling)` on tool listing and tool calls. A token issued before this change carries no level scope, reads as `all`, and keeps its previous, ceiling-capped level. `getMcpConnectionInfo` now also returns `writeToolsCeiling`.
