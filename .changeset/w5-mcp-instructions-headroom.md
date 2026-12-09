---
"@checkstack/ai-backend": minor
---

The MCP `initialize.instructions` are now a short index with comfortable headroom under the 4096-character limit some clients apply (budget 3000, enforced by a test with ten guides on the compact toolset). The finding-tools, investigating and ids sections are one-liners; their full text, plus the date rule, moved to a new `platform.working-rules` guide read with `ai_getGuidance`. As a result `ai_getGuidance` is now also listed for principals who hold `ai_findTools` or `system_issues`. Chat and the headless agent keep the full sections.
