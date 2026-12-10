---
"@checkstack/dashboards-backend": patch
"@checkstack/ai-backend": minor
---

`dashboards.getBuildingBlocks` no longer gets cut off for MCP clients. Without arguments it now returns a compact overview (every panel type with its option names and allowed values, every data source, every widget) that fits the per-result budget; pass `visualization` for a panel type's full options schema or `dataSourceId` for a data source's query schema, example and how to find its ids. Before, the full catalogue exceeded the 12,000-character budget used when the client's context window is unknown, so panel types and data sources were silently dropped. `@checkstack/ai-backend` exports `MAX_TOOL_RESULT_CHARS` so tools can test against that budget.
