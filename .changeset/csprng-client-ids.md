---
"@checkstack/ai-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/ui": patch
"@checkstack/queue-memory-backend": patch
---

Client-side ids (chat messages, dashboard panels, toasts, in-memory queue job ids) come from the CSPRNG instead of `Math.random`.
