---
"@checkstack/backend-api": patch
"@checkstack/ai-backend": patch
---

Add `toInputJsonSchema` (zod input mode; `toJsonSchema` gains an optional `io`). AI tool input schemas (serializer, MCP `tools/list`, the `check:ai-surface` guard) now use it, so fields with a `.default()` are no longer advertised as required and strict MCP clients can omit them. Output schemas are unchanged. The `check:ai-surface` guard now also rejects chat-only approval wording in tool descriptions.
