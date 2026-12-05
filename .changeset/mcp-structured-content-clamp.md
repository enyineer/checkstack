---
"@checkstack/ai-backend": patch
---

MCP `tools/call` now always returns `structuredContent` for a tool that advertises an `outputSchema`, even when the result is larger than the model-output size clamp. Previously an oversized object result (e.g. a large list or search) dropped `structuredContent`, so strict MCP clients such as Claude Code failed with "Tool X has an output schema but did not return structured content". The full result is sent as `structuredContent`; the text content block stays clamped with its `_truncated` hint. The docs search index is regenerated to reflect the updated MCP server docs.
