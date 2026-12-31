---
"@checkstack/ai-backend": patch
---

An unattended AI agent run checks a change with the tool's dry run before it writes, like chat and MCP do. An invalid draft (for example a dashboard with an unknown data source) is rejected with its issues so the model can correct it.
