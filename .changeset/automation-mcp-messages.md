---
"@checkstack/ai-backend": patch
---

The MCP server now answers unusual JSON-RPC messages correctly: batches from clients on protocol 2025-03-26, client responses, messages without an id and bodies that are no message, which used to fail with a server error.
