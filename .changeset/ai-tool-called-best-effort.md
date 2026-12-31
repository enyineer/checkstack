---
"@checkstack/ai-backend-api": patch
"@checkstack/ai-backend": patch
---

The `ai.tool.called` hook is best-effort: when the queue is unavailable, the event is logged and dropped, and the tool call is not affected. The assistant's docs index says so too.
