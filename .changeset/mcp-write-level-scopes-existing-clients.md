---
"@checkstack/auth-backend": patch
---

MCP clients registered before the per-connection write levels can sign in again. Better Auth only lets a client request scopes from its own stored list, and those clients' lists predate `checkstack:write:none` and `checkstack:write:safe`. Because discovery now advertises both, every sign-in from such a client (for example a cached `mcp-remote` registration) failed with `invalid_scope`. A migration now grants the write-level scopes those clients could already reach: `checkstack:write:safe` only where `checkstack:write` was already allowed, and `checkstack:write:none` to every MCP-bundle client. No client gains more access. A new test fails when discovery advertises a scope that no migration grants to existing clients.
