---
"@checkstack/auth-frontend": minor
"@checkstack/auth-common": minor
"@checkstack/ai-backend": patch
---

Show the compact MCP endpoint in the UI. The **MCP Server** settings tab lists both the full endpoint and the compact endpoint (`?toolset=compact`), and the **Connect an AI agent** setup gives each client the right one: Claude Code keeps the full endpoint (it loads tool definitions on demand), while opencode, Codex, VS Code, Claude on the web and desktop, and other clients get the compact endpoint so connecting Checkstack does not fill their context window. Each client's setup says which toolset it uses and why. `@checkstack/auth-common` now exports the shared `mcpToolsetSchema`, `McpToolset` and `MCP_TOOLSET_PARAM`, which the MCP server uses too.
