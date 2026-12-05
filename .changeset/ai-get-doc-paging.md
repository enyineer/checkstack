---
"@checkstack/ai-backend": patch
"@checkstack/ai-common": minor
---

Fix the MCP `ai_getDoc` tool failing with "Tool ai_getDoc has an output schema but did not return structured content" for long pages such as `user-guide/concepts/log-streams` (59 of 169 pages were affected). A result over the 12,000-character tool-result clamp was replaced by a truncation envelope, so the MCP server omitted `structuredContent` while still advertising an `outputSchema`, which strict MCP clients reject. `getDoc` now pages long content instead: it takes an optional `offset` and returns `offset`, `nextOffset` (while more follows) and `totalChars`, keeping every result under the clamp. A test reads every generated docs-index page through the MCP handler and the production clamp. The docs index is regenerated for the updated context-tools page.
