---
"@checkstack/ai-backend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
---

Integrate the one-page health check editor with the team-scoped gating fixes.

- The AI docs index reflects the merged health check editor and settings docs.
- The provenance lock is never "loading" on a create page that has no entity yet.
- Environment labels report loading until the access verdict is known.
- The health checks list and landing stat read status only through the gated status query.
