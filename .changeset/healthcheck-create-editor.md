---
"@checkstack/healthcheck-frontend": patch
---

Fix creating a health check from the strategy picker. Choosing a strategy navigated to `/health-checks/new?strategy=...`, which is the create route itself, so the picker showed again and the editor never opened. The create route now renders the editor for the unsaved check once a strategy is in the query.
