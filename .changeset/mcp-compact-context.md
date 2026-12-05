---
"@checkstack/ai-backend": minor
---

Make the MCP server much cheaper on an AI client's context window.

- **Compact toolset.** Connect with `/api/ai/mcp?toolset=compact` to list only the core tools plus two gateway tools, `ai_callTool` (reads, `readOnlyHint`) and `ai_callWriteTool` (changes, `destructiveHint`). The agent finds the rest with `ai_findTools`, whose results then include each tool's `inputSchema`. A gateway call goes through exactly the same authorization, write policy, budget, propose/apply and audit as a direct call. Use it for clients that load every listed tool into context up front (Claude on the web and desktop): the full list is several hundred tools and tens of thousands of tokens.
- **Guides on demand.** `initialize.instructions` now lists the domain guides by id and title instead of inlining them (Claude Code truncated the long instructions mid-guide). The model reads a guide with the new MCP-only `ai_getGuidance` tool.
- **Bounded results.** Tool results are sent only as the clamped, untrusted-data-wrapped text block, as compact JSON. Chat and headless results are compact JSON too, which cuts their size by roughly a third.

BREAKING CHANGES: `tools/list` no longer advertises `outputSchema` and `tools/call` no longer returns `structuredContent`. Clients such as Claude Code showed the full, unclamped `structuredContent` to the model, bypassing the per-result size clamp and the untrusted-data wrapper, and the output schemas were the largest part of `tools/list`. Read the result from the text content block instead.

Also regenerates the AI docs index for the updated "MCP server" and "Connect an MCP client" pages.
