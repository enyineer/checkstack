---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ui": minor
"@checkstack/ai-backend": patch
---

Show every signed-in user how to connect their own AI agent to the MCP server.

- New `getMcpConnectionInfo` query for any signed-in user, returning only whether the MCP server is enabled (the admin settings stay behind `getMcpOAuthSettings`). It is also an AI read tool.
- New **Connect an AI agent** card on the Profile page, shown while the MCP server is on, with copyable setup for Claude Code, opencode, Codex, VS Code, the Claude apps and other clients. The admin **Connect a client** card on the MCP Server tab now shows the same per-client setup.
- `CopyableValue` gains a `multiline` prop that keeps line breaks and indentation, for config files, and single-line values now wrap at spaces first (a command keeps its URL on one line) instead of breaking anywhere.
- The "Connect an AI client over MCP" guide now covers each client, and the docs index reflects it.
- Profile page: every section (account details, connect an AI agent, sessions) is now a plain card of the same width and header style under a page header, top-aligned so the page scrolls normally. Before, the cards had mismatched styles, and once they were taller than the screen the profile form was squashed to nothing and the top of the page could not be scrolled into view.
