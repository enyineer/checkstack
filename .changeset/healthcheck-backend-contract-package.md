---
"@checkstack/healthcheck-backend": major
---

Move the health check cross-plugin backend contract into `@checkstack/healthcheck-backend-api` so domain plugins no longer depend on the health check backend. The backend also contributes to the catalog system hub and the dashboards block extension point through their contract packages.

BREAKING CHANGES:
- `healthCheckHooks` is no longer exported from `@checkstack/healthcheck-backend`. Import it from `@checkstack/healthcheck-backend-api`.
- `HEALTH_ENTITY_KIND`, `classifyHealthChange` and `HealthChangeClassification` moved to `@checkstack/healthcheck-backend-api`.
