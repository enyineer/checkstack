---
"@checkstack/ai-backend": patch
---

Shortening a long chat no longer loses older messages: an empty or cut-off summary keeps the full history, and every message that is left out has been read by the summary.
